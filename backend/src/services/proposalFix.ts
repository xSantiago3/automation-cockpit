import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snow } from '../clients/servicenow.js';
import { cached } from '../cache.js';
import { MIN, parseSnow } from './incidents.js';
import { mask } from './journey.js';

/**
 * "Como destravar": para a etapa/erro em que a proposta está presa, junta
 *  1. o catálogo de correções conhecidas (config/fixes.json, editável);
 *  2. como incidentes do mesmo erro/etapa foram resolvidos de fato no ServiceNow (90 dias);
 *  3. o problema (PRB) de referência: contorno e causa;
 *  4. a saúde do robô que aplica a correção (última ação, incidentes abertos sem ele atuar).
 */

interface FixDef {
  id: string;
  title: string;
  match: { codes?: string[]; stages?: string[] };
  cause?: string;
  steps: string[];
  robot?: string;
  robotLabel?: string;
  problem?: string;
  doneWhen?: { action?: string };
}

const FIXES_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../config/fixes.json');
const loadFixes = (): FixDef[] => {
  try {
    return (JSON.parse(fs.readFileSync(FIXES_PATH, 'utf8')) as { fixes: FixDef[] }).fixes ?? [];
  } catch {
    return [];
  }
};

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const HOUR = 60 * MIN;
const stripHtml = (s: string) =>
  s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#34;|&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Códigos de erro (ERR1001, ABC0042…) e etapa ("fase VALIDAÇÃO DE DOCUMENTOS") citados no texto dos incidentes. */
export function extractSignals(texts: string[]) {
  const codes = new Set<string>();
  const stages = new Set<string>();
  for (const t of texts) {
    for (const m of t.matchAll(/\b([A-Z]{3,5}\d{3,4})\b/g)) if (!/^(INC|PRB|CHG|RITM|REQ|TASK|SCTASK|KB)\d/.test(m[1])) codes.add(m[1]);
    const s = /\bfase\s+(?:de\s+)?([A-ZÀ-Ú][A-ZÀ-Ú ]{3,40}?)(?=\s*,|\s+com\b|\s*$|\s*\.)/.exec(t);
    if (s) stages.add(s[1].trim());
  }
  return { codes: [...codes].slice(0, 5), stages: [...stages].slice(0, 3) };
}

/* ----------------------------------------------------- histórico SNOW */

async function history(key: string, client?: string) {
  return cached(`fix:hist:${key}:${client ?? ''}`, 30 * MIN, async () => {
    const r = await snow.get<{ result: Record<string, { value: string; display_value: string }>[] }>('/api/now/table/incident', {
      sysparm_query: `opened_at>=javascript:gs.daysAgoStart(90)^resolved_atISNOTEMPTY^short_descriptionLIKE${key}${client ? `^company.name=${client}` : ''}^ORDERBYDESCresolved_at`,
      sysparm_fields: 'number,resolved_by,close_code,close_notes,calendar_duration,opened_at,resolved_at,problem_id',
      sysparm_display_value: 'all',
      sysparm_exclude_reference_link: 'true',
      sysparm_limit: 400,
    });
    const rows = r.result;
    const autoRe = new RegExp(process.env.SNOW_AUTOMATION_RESOLVER || 'Automation Assistant', 'i');
    const durs = rows
      .map((x) => parseSnow(x.resolved_at?.value) - parseSnow(x.opened_at?.value))
      .filter((d) => Number.isFinite(d) && d >= 0)
      .sort((a, b) => a - b);
    // Agrupa as notas de encerramento pelas linhas que descrevem a solução.
    const groups = new Map<string, { text: string; count: number; examples: string[] }>();
    for (const x of rows) {
      const notes = (x.close_notes?.display_value ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
      const key2 = notes.filter((l) => /^(análise|analise|causa|manualidade|solução|solucao|ação|acao|correção|correcao|tratativa)\b/i.test(l)).join('\n') || notes.slice(0, 2).join('\n');
      if (!key2) continue;
      const g = groups.get(key2) ?? { text: mask(key2).slice(0, 400), count: 0, examples: [] };
      g.count++;
      if (g.examples.length < 3) g.examples.push(x.number.value);
      groups.set(key2, g);
    }
    const resolvers = new Map<string, number>();
    for (const x of rows) {
      const who = autoRe.test(x.resolved_by?.display_value ?? '') ? 'Automação' : 'Analista';
      resolvers.set(who, (resolvers.get(who) ?? 0) + 1);
    }
    const problems = [...new Set(rows.map((x) => x.problem_id?.display_value).filter(Boolean))].slice(0, 3);
    return {
      key,
      resolved: rows.length,
      automatedPct: rows.length ? Math.round((100 * (resolvers.get('Automação') ?? 0)) / rows.length) : null,
      medianMin: durs.length ? Math.round(durs[Math.floor(durs.length / 2)] / MIN) : null,
      resolutions: [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 4),
      problems,
    };
  });
}

/* ------------------------------------------------------------ PRB */

async function problem(number: string) {
  return cached(`fix:prb:${number}`, 60 * MIN, async () => {
    const r = await snow.get<{ result: Record<string, string>[] }>('/api/now/table/problem', {
      sysparm_query: `number=${number}`,
      sysparm_fields: 'number,short_description,state,known_error,workaround,cause_notes,fix_notes,sys_id',
      sysparm_display_value: 'true',
      sysparm_exclude_reference_link: 'true',
      sysparm_limit: 1,
    });
    const p = r.result[0];
    if (!p) return null;
    const cut = (s?: string) => (s ? mask(stripHtml(s)).slice(0, 900) : '');
    return {
      number: p.number,
      title: p.short_description,
      state: p.state,
      knownError: p.known_error === 'true',
      workaround: cut(p.workaround),
      cause: cut(p.cause_notes),
      fix: /^n\/?a$/i.test(stripHtml(p.fix_notes ?? '')) ? '' : cut(p.fix_notes),
      url: `${process.env.SNOW_URL?.replace(/\/+$/, '')}/nav_to.do?uri=problem.do?sys_id=${p.sys_id}`,
    };
  });
}

/* -------------------------------------------------------- robô */

async function robotHealth(tag: string, codes: string[]) {
  return cached(`fix:robot:${tag}:${codes.join()}`, 10 * MIN, async () => {
    const [last, open] = await Promise.all([
      snow.get<{ result: { sys_created_on: string }[] }>('/api/now/table/sys_journal_field', {
        sysparm_query: `name=incident^element=work_notes^valueLIKE[${tag}]^sys_created_on>=javascript:gs.daysAgoStart(60)^ORDERBYDESCsys_created_on`,
        sysparm_fields: 'sys_created_on',
        sysparm_limit: 1,
      }),
      codes.length
        ? snow.get<{ result: { stats: { count: string } } }>('/api/now/stats/incident', {
            sysparm_query: `stateIN1,2,3^${codes.map((c) => `short_descriptionLIKE${c}`).join('^OR')}`,
            sysparm_count: 'true',
          })
        : Promise.resolve(null),
    ]);
    const lastAt = parseSnow(last.result[0]?.sys_created_on);
    const silentMs = Number.isFinite(lastAt) ? Date.now() - lastAt : null;
    const openCount = open ? Number(open.result.stats.count || 0) : null;
    return {
      tag,
      lastActionAt: Number.isFinite(lastAt) ? new Date(lastAt).toISOString() : null,
      silentHours: silentMs == null ? null : Math.round(silentMs / HOUR),
      openIncidents: openCount,
      // Parado: sem atuar há mais de 24h com incidentes do tipo dele abertos (ou sem nenhuma ação em 60 dias).
      stalled: silentMs == null ? true : silentMs > 24 * HOUR && (openCount ?? 1) > 0,
    };
  });
}

/* ------------------------------------------------------- montagem */

export async function fixAdvice(x: {
  client?: string;
  currentStage?: string | null;
  signals: { codes: string[]; stages: string[] };
  actions: { action: string; ok: boolean; at: number }[];
}) {
  const cat = loadFixes();
  const cur = x.currentStage ? norm(x.currentStage) : '';
  const stuckStages = x.signals.stages.map(norm);

  const matched = cat.filter((f) => {
    const codes = (f.match.codes ?? []).map((c) => c.toUpperCase());
    const stages = (f.match.stages ?? []).map(norm);
    return codes.some((c) => x.signals.codes.includes(c)) || stages.some((s) => s === cur || stuckStages.includes(s));
  });

  // Chave do histórico: códigos de erro citados; sem código, a etapa atual (ex.: "Assinatura do contrato").
  const keys = x.signals.codes.length ? x.signals.codes.slice(0, 2) : cur && cur.length > 5 ? [x.currentStage!] : [];

  const [hist, items] = await Promise.all([
    Promise.all(keys.map((k) => history(k, x.signals.codes.length ? undefined : x.client).catch(() => null))),
    Promise.all(
      matched.map(async (f) => {
        const [prb, robot] = await Promise.all([f.problem ? problem(f.problem).catch(() => null) : null, f.robot ? robotHealth(f.robot, f.match.codes ?? []).catch(() => null) : null]);
        // A proposta já passou da trava? (ação de conclusão com sucesso, ou etapa atual diferente da etapa da trava)
        const done = f.doneWhen?.action ? x.actions.find((a) => a.action === f.doneWhen!.action && a.ok) : undefined;
        const fixStages = (f.match.stages ?? []).map(norm);
        const stillThere = fixStages.length ? fixStages.includes(cur) : !done;
        return {
          id: f.id,
          title: f.title,
          cause: f.cause ?? '',
          steps: f.steps,
          robot: robot ? { ...robot, label: f.robotLabel ?? f.robot! } : null,
          problem: prb,
          status: done ? ('resolved' as const) : stillThere ? ('stuck' as const) : ('passed' as const),
          resolvedAt: done ? new Date(done.at).toISOString() : null,
        };
      }),
    ),
  ]);

  return {
    signals: x.signals,
    items,
    history: hist.filter((h): h is NonNullable<typeof h> => Boolean(h && h.resolved)),
  };
}

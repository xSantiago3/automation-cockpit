import { snow } from '../clients/servicenow.js';
import { UpstreamError } from '../clients/http.js';
import { active, dqlStr, tenantsFor, type DtTenant } from '../clients/dynatrace.js';
import { cached } from '../cache.js';
import { config } from '../config.js';
import { FIELDS, MIN, parseSnow, toIncident, type Row } from './incidents.js';
import { mask, parseAutomationNote } from './journey.js';
import { extractSignals, fixAdvice } from './proposalFix.js';

/**
 * Consulta de proposta: onde ela está parada e por quê.
 * Fonte: bizevents do Dynatrace, em todo tenant que os publica (um por cliente). Cruza com o
 * ServiceNow: incidentes e notas de robô que citam a proposta.
 *
 * Formato dos eventos (definido por este projeto; o README tem um exemplo de cada):
 *  - Eventos da jornada (qualquer event.type), todos com journey.proposal:
 *      journey.phase        macrofase (vazio = "Geral")
 *      journey.step         etapa dentro da macrofase (sem ela, vale journey.milestone)
 *      journey.status_code  código HTTP da chamada (>= 400 = erro)
 *      journey.result       "success" ou a descrição da falha
 *      journey.action       ação executada num avanço de fase
 *      journey.message      mensagem de retorno
 *      journey.from_stage / journey.to_stage   fases de origem e destino num avanço
 *      journey.polling      true em consultas repetitivas (polling de tela): contadas à parte
 *  - event.type "workflow.stage_advanced": um avanço de fase (com journey.action e journey.result).
 *  - event.type "workflow.current_stage" (opcional): stage.name, stage.id, stage.group, stage.status
 *    e stage.started_at (ISO-8601 com fuso).
 *  - event.type "workflow.stage_map" (opcional): stage_map, um JSON
 *    { status: { code, label }, groups: [{ id, name, date, color: GREEN | YELLOW | RED,
 *      stages: [{ name, status, position, startedAt, endedAt, mandatory }] }] }.
 */

const DAYS = 30;
const WORKFLOW_APP = (process.env.DT_WORKFLOW_APP ?? '').trim();
const HOUR = 60 * MIN;
const EV_ADVANCED = 'workflow.stage_advanced';
const EV_CURRENT = 'workflow.current_stage';
const EV_MAP = 'workflow.stage_map';
/** Polling não entra na timeline (a não ser que tenha dado erro): é contado à parte. */
const IS_POLLING = 'coalesce(toBoolean(journey.polling), false)';

type J = Record<string, unknown>;
const str = (v: unknown) => (v == null ? '' : String(v));
const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
const OK_RE = /^(success|sucesso)$/i;

export type Severity = 'critical' | 'warning' | 'info' | 'ok';
export interface Finding {
  severity: Severity;
  text: string;
  at?: string;
}

/* ----------------------------------------------------------- tenant */

async function findTenant(p: string, client?: string): Promise<DtTenant | null> {
  const list = (client ? tenantsFor(client) : active()).filter((t) => t.mode === 'platform');
  if (!list.length) throw new UpstreamError('Dynatrace', 503, client ? `nenhum tenant Dynatrace configurado para ${client}` : 'nenhum tenant Dynatrace configurado');
  if (list.length === 1) return list[0];
  const counts = await Promise.all(
    list.map((t) =>
      t
        .dql<{ n: string }>(`fetch bizevents, from:now()-${DAYS}d | filter journey.proposal == ${dqlStr(p)} | summarize n = count()`)
        .then((r) => Number(r[0]?.n ?? 0))
        .catch(() => 0),
    ),
  );
  const best = counts.indexOf(Math.max(...counts));
  return counts[best] > 0 ? list[best] : null;
}

/* ------------------------------------------------------- consulta */

export async function proposalStatus(proposta: string, client?: string, force = false) {
  const p = proposta.trim();
  if (!/^\d{6,12}$/.test(p)) throw new UpstreamError('Proposta', 400, `número de proposta inválido: ${proposta}`);
  return cached(`proposal:${p}:${client ?? ''}`, MIN, () => build(p, client), force);
}

async function build(p: string, client?: string) {
  const [t, snowSide] = await Promise.all([findTenant(p, client), relatedInSnow(p).catch((e: Error) => ({ incidents: [], notes: [], signals: { codes: [] as string[], stages: [] as string[] }, error: e.message }))]);
  if (!t) {
    if (snowSide.incidents.length || snowSide.notes.length) return { found: false as const, proposta: p, ...snowSide, message: `Proposta ${p} sem eventos de jornada no Dynatrace nos últimos ${DAYS} dias.` };
    throw new UpstreamError('Proposta', 404, `proposta ${p} não encontrada no Dynatrace (últimos ${DAYS} dias) nem no ServiceNow`);
  }

  const P = dqlStr(p);
  const [events, phaseRows, mapRows, noiseRows] = await Promise.all([
    t.dql<J>(
      [
        `fetch bizevents, from:now()-${DAYS}d`,
        `filter journey.proposal == ${P}`,
        `filter not(${IS_POLLING}) or toLong(journey.status_code) >= 400`,
        'sort timestamp desc',
        'limit 1000',
        'fields timestamp, event.type, journey.phase, journey.step, journey.milestone, journey.status_code, journey.result, journey.action, journey.message, journey.from_stage, journey.to_stage, journey.polling',
      ].join(' | '),
    ),
    t
      .dql<J>(`fetch bizevents, from:now()-${DAYS}d | filter journey.proposal == ${P} and event.type == "${EV_CURRENT}" | sort timestamp desc | limit 1 | fields timestamp, stage.name, stage.id, stage.group, stage.status, stage.started_at`)
      .catch(() => []),
    t
      .dql<J>(`fetch bizevents, from:now()-${DAYS}d | filter journey.proposal == ${P} and event.type == "${EV_MAP}" | sort timestamp desc | limit 1 | fields timestamp, stage_map`)
      .catch(() => []),
    t
      .dql<J>(`fetch bizevents, from:now()-${DAYS}d | filter journey.proposal == ${P} | summarize n = count(), polling = countIf(${IS_POLLING}), firstAt = min(timestamp), lastAt = max(timestamp)`)
      .catch(() => []),
  ]);

  // ----- timeline compacta (ordem cronológica, eventos iguais em sequência viram uma linha ×N)
  type Ev = { at: number; type: string; macro: string; step: string; code: number | null; result: string; action: string; message: string; from: string; to: string; polling: boolean };
  const evs: Ev[] = events
    .map((e) => ({
      at: Date.parse(str(e.timestamp)),
      type: str(e['event.type']),
      macro: str(e['journey.phase']) || 'Geral',
      step: str(e['journey.step']) || str(e['journey.milestone']) || str(e['event.type']),
      code: num(e['journey.status_code']),
      result: str(e['journey.result']),
      action: str(e['journey.action']),
      message: mask(str(e['journey.message'])),
      from: str(e['journey.from_stage']),
      to: str(e['journey.to_stage']),
      polling: /^true$/i.test(str(e['journey.polling'])),
    }))
    .filter((e) => Number.isFinite(e.at))
    .sort((a, b) => a.at - b.at);

  const isError = (e: Ev) => (e.code != null && e.code >= 400) || (e.result !== '' && !OK_RE.test(e.result));
  const kindOf = (e: Ev) => (isError(e) ? 'error' : e.type === EV_ADVANCED || e.action ? 'advance' : 'milestone');

  type Line = { at: string; until: string; count: number; macro: string; step: string; kind: 'error' | 'advance' | 'milestone'; code: number | null; detail: string };
  const timeline: Line[] = [];
  for (const e of evs) {
    if (e.polling && !isError(e)) continue;
    const kind = kindOf(e);
    const detail = [e.action && `ação ${e.action}`, e.result && !OK_RE.test(e.result) ? e.result : '', e.message && !OK_RE.test(e.message) ? e.message : '', e.from && `fase ${e.from}${e.to ? ` → ${e.to}` : ''}`]
      .filter(Boolean)
      .join(' · ');
    const last = timeline[timeline.length - 1];
    if (last && last.macro === e.macro && last.step === e.step && last.kind === kind && last.code === e.code && last.detail === detail) {
      last.count++;
      last.until = new Date(e.at).toISOString();
      continue;
    }
    timeline.push({ at: new Date(e.at).toISOString(), until: new Date(e.at).toISOString(), count: 1, macro: e.macro, step: e.step, kind, code: e.code, detail });
  }

  // ----- fase atual + mapa (workflow)
  const ph = phaseRows[0];
  const phaseStart = ph?.['stage.started_at'] ? Date.parse(str(ph['stage.started_at'])) : NaN;
  let map: ReturnType<typeof parseMap> | null = null;
  try {
    map = mapRows[0]?.stage_map ? parseMap(JSON.parse(str(mapRows[0].stage_map))) : null;
  } catch {
    map = null;
  }

  const lastEv = evs[evs.length - 1];
  const noise = noiseRows[0] ?? {};
  const lastActivity = noise.lastAt ? Date.parse(str(noise.lastAt)) : lastEv?.at ?? NaN;

  // Sem workflow: a "fase atual" é a última etapa da jornada, desde o início da sequência atual nela.
  let runStart = lastEv?.at ?? NaN;
  if (lastEv) {
    for (let k = evs.length - 1; k >= 0 && evs[k].macro === lastEv.macro && evs[k].step === lastEv.step; k--) runStart = evs[k].at;
  }
  const current = ph
    ? {
        group: str(ph['stage.group']),
        stage: str(ph['stage.name']),
        status: str(ph['stage.status']),
        since: Number.isFinite(phaseStart) ? new Date(phaseStart).toISOString() : null,
        // Quando a fase foi lida do workflow pela última vez (o evento só existe quando alguém consulta).
        checkedAt: new Date(str(ph.timestamp)).toISOString(),
        source: 'workflow',
      }
    : lastEv
      ? { group: lastEv.macro, stage: lastEv.step, status: '', since: new Date(runStart).toISOString(), checkedAt: new Date(lastEv.at).toISOString(), source: 'journey' }
      : null;

  // Macrofases na ordem em que apareceram (para clientes sem mapa de fases).
  const macros: { name: string; first: string; last: string; errors: number; events: number }[] = [];
  for (const e of evs) {
    if (e.macro === 'Geral') continue;
    let m = macros.find((x) => x.name === e.macro);
    if (!m) macros.push((m = { name: e.macro, first: new Date(e.at).toISOString(), last: '', errors: 0, events: 0 }));
    m.last = new Date(e.at).toISOString();
    m.events++;
    if (isError(e)) m.errors++;
  }

  const findings = diagnose({ current, map, evs, isError, lastActivity, phaseStart: Number.isFinite(phaseStart) ? phaseStart : runStart });

  // Como destravar: catálogo + histórico do SNOW + PRB + saúde do robô, para a trava atual.
  const fix = await fixAdvice({
    client: t.clients[0],
    currentStage: current?.stage ?? null,
    signals: snowSide.signals,
    actions: evs.filter((e) => e.action).map((e) => ({ action: e.action, ok: !isError(e), at: e.at })),
  }).catch(() => null);

  return {
    found: true as const,
    proposta: p,
    tenant: t.id,
    client: t.clients[0] ?? t.id,
    // DT_WORKFLOW_APP (opcional): app do Dynatrace que mostra o workflow; sem ele, abre o tenant.
    dynatraceUrl: map && WORKFLOW_APP ? `${t.url}/ui/apps/${WORKFLOW_APP}/` : `${t.url}/ui/`,
    status: map?.status ?? null,
    current,
    map: map?.groups ?? null,
    macros,
    findings,
    main: findings[0] ?? null,
    fix,
    timeline: timeline.reverse(), // mais recente primeiro
    stats: {
      events: Number(noise.n ?? evs.length),
      polling: Number(noise.polling ?? 0),
      errors: evs.filter(isError).length,
      first: noise.firstAt ? new Date(str(noise.firstAt)).toISOString() : evs[0] ? new Date(evs[0].at).toISOString() : null,
      lastActivity: Number.isFinite(lastActivity) ? new Date(lastActivity).toISOString() : null,
      truncated: events.length >= 1000,
    },
    ...snowSide,
  };
}

/* ------------------------------------------------------------ mapa */

function parseMap(m: J) {
  const st = (m.status ?? {}) as J;
  const groups = ((m.groups as J[]) ?? []).map((g) => ({
    id: Number(g.id),
    name: str(g.name),
    color: str(g.color).toUpperCase() || 'GRAY',
    date: g.date ? str(g.date) : null,
    stages: ((g.stages as J[]) ?? []).map((s) => ({
      name: str(s.name),
      status: str(s.status),
      position: str(s.position),
      startedAt: s.startedAt ? str(s.startedAt) : null,
      endedAt: s.endedAt ? str(s.endedAt) : null,
      mandatory: Boolean(s.mandatory),
    })),
  }));
  return { status: { code: str(st.code), label: str(st.label) }, groups };
}

/* ----------------------------------------------------- diagnóstico */

function fmtDur(ms: number) {
  const m = Math.round(ms / MIN);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${String(m % 60).padStart(2, '0')}min`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
const brt = (ms: number) => new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

function diagnose(x: {
  current: { group: string; stage: string; status: string; since: string | null; checkedAt: string; source: string } | null;
  map: ReturnType<typeof parseMap> | null;
  evs: { at: number; type: string; macro: string; step: string; code: number | null; result: string; action: string; message: string }[];
  isError: (e: never) => boolean;
  lastActivity: number;
  phaseStart: number;
}): Finding[] {
  const out: Finding[] = [];
  const now = Date.now();
  const isError = x.isError as (e: (typeof x.evs)[number]) => boolean;

  // 1. Semáforo do mapa
  for (const g of x.map?.groups ?? []) {
    if (g.color === 'RED') out.push({ severity: 'critical', text: `Grupo ${g.name} com semáforo VERMELHO no workflow.` });
    else if (g.color === 'YELLOW') out.push({ severity: 'warning', text: `Grupo ${g.name} com semáforo AMARELO no workflow (atenção ao prazo).` });
  }

  // 2. Erro depois da última mudança de fase
  const sinceMs = Number.isFinite(x.phaseStart) ? x.phaseStart : 0;
  const errs = x.evs.filter((e) => isError(e) && e.at >= sinceMs);
  const lastErr = errs[errs.length - 1];
  if (lastErr) {
    const what = [lastErr.code != null && lastErr.code >= 400 ? `HTTP ${lastErr.code}` : '', lastErr.result && !OK_RE.test(lastErr.result) ? lastErr.result : '', lastErr.message && !OK_RE.test(lastErr.message) ? `"${lastErr.message}"` : '']
      .filter(Boolean)
      .join(' · ');
    out.push({ severity: 'critical', text: `Falha em "${lastErr.step}" (${lastErr.macro})${what ? `: ${what}` : ''}${errs.length > 1 ? ` · ${errs.length}${errs.length >= 1000 ? '+' : ''} falhas desde ${brt(sinceMs)}` : ''}.`, at: new Date(lastErr.at).toISOString() });
  } else {
    // Falhas recentes antes da sequência atual: a proposta pode ter se recuperado, mas vale registrar.
    const recent = x.evs.filter((e) => isError(e) && e.at >= now - 24 * HOUR);
    const r = recent[recent.length - 1];
    if (r) {
      const steps = [...new Set(recent.map((e) => e.step))].slice(0, 3).join(', ');
      out.push({
        severity: 'warning',
        text: `${recent.length} falha(s) nas últimas 24h (${steps}); a última foi HTTP ${r.code ?? '—'} em "${r.step}". Os eventos seguintes deram certo.`,
        at: new Date(r.at).toISOString(),
      });
    }
  }

  // 3. Último avanço de fase tentado
  const adv = [...x.evs].reverse().find((e) => e.type === EV_ADVANCED);
  if (adv) {
    const ok = !isError(adv);
    out.push({ severity: ok ? 'ok' : 'critical', text: `Último avanço de fase${adv.action ? ` (${adv.action})` : ''}: ${ok ? 'sucesso' : adv.result || 'falhou'}${adv.message && !OK_RE.test(adv.message) ? ` · ${adv.message}` : ''}.`, at: new Date(adv.at).toISOString() });
  }

  // 4. Tempo na fase atual
  const newer = x.current?.source === 'workflow' && adv && adv.at > Date.parse(x.current.checkedAt);
  if (newer) out.push({ severity: 'info', text: `Houve avanço de fase (${adv!.action || 'workflow'}) depois da última leitura da fase atual (${brt(Date.parse(x.current!.checkedAt))}): a fase pode já ter mudado.`, at: new Date(adv!.at).toISOString() });
  if (x.current?.since) {
    const ms = now - Date.parse(x.current.since);
    const label = x.current.group && x.current.group !== x.current.stage ? `${x.current.group} › ${x.current.stage}` : x.current.stage;
    out.push({ severity: ms > 48 * HOUR ? 'warning' : 'info', text: `Na fase ${label} há ${fmtDur(ms)} (desde ${brt(Date.parse(x.current.since))}).`, at: x.current.since });
  }

  // 5. Sem atividade
  if (Number.isFinite(x.lastActivity) && now - x.lastActivity > 24 * HOUR) {
    out.push({ severity: 'warning', text: `Nenhum sistema registrou atividade na proposta há ${fmtDur(now - x.lastActivity)} (último evento em ${brt(x.lastActivity)}).`, at: new Date(x.lastActivity).toISOString() });
  }

  if (!out.some((f) => f.severity === 'critical' || f.severity === 'warning')) out.unshift({ severity: 'ok', text: 'Nenhum erro ou atraso identificado na jornada recente.' });
  const rank: Record<Severity, number> = { critical: 0, warning: 1, info: 2, ok: 3 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/* ------------------------------------------------------- ServiceNow */

async function relatedInSnow(p: string) {
  // p já foi validado como só dígitos.
  const exact = new RegExp(`(^|\\D)${p}(\\D|$)`);
  const [inc, notes] = await Promise.all([
    snow.get<{ result: Row[] }>('/api/now/table/incident', {
      sysparm_query: `opened_at>=javascript:gs.daysAgoStart(180)^short_descriptionLIKE${p}^ORdescriptionLIKE${p}^ORDERBYDESCopened_at`,
      sysparm_fields: `${FIELDS},description`,
      sysparm_display_value: 'all',
      sysparm_exclude_reference_link: 'true',
      sysparm_limit: 40,
    }),
    snow.get<{ result: { value: string; sys_created_on: string }[] }>('/api/now/table/sys_journal_field', {
      sysparm_query: `name=incident^element=work_notes^sys_created_on>=javascript:gs.daysAgoStart(180)^valueLIKE${config.robotTag}^valueLIKE${p}^ORDERBYDESCsys_created_on`,
      sysparm_fields: 'value,sys_created_on',
      sysparm_limit: 15,
    }),
  ]);
  // LIKE casa substrings (123456 dentro de 1123456): exige o número isolado.
  const rows = inc.result.filter((r) => exact.test(`${r.short_description?.display_value ?? ''} ${r.description?.display_value ?? ''}`)).slice(0, 20);
  return {
    // Códigos de erro e etapa citados nos incidentes: base para "como destravar".
    signals: extractSignals(rows.map((r) => `${r.short_description?.display_value ?? ''}\n${r.description?.display_value ?? ''}`)),
    incidents: rows
      .map(toIncident)
      .map((i) => ({
      number: i.number,
      url: i.url,
      description: mask(i.description),
      state: i.state,
      client: i.client,
      openedAt: new Date(i.openedAt).toISOString(),
      resolvedAt: i.resolvedAt == null ? null : new Date(i.resolvedAt).toISOString(),
      automated: i.automated,
    })),
    notes: notes.result
      .filter((n) => exact.test(n.value))
      .map((n) => ({ n: parseAutomationNote(n.value), at: parseSnow(n.sys_created_on) }))
      .filter((x) => x.n)
      .map((x) => ({ robot: x.n!.robot, action: x.n!.action, status: x.n!.status, text: mask(x.n!.text).slice(0, 600), at: new Date(x.at).toISOString() })),
  };
}

/** Resumo curto para o agente. */
export async function proposalForAgent(args: { proposta: string; cliente?: string }) {
  const r = await proposalStatus(String(args.proposta), args.cliente);
  if (!r.found) return r;
  return {
    proposta: r.proposta,
    cliente: r.client,
    status: r.status,
    fase_atual: r.current,
    motivo_principal: r.main,
    achados: r.findings,
    mapa: r.map?.map((g) => ({ grupo: g.name, semaforo: g.color, etapas: g.stages.map((s) => `${s.name} (${s.status}/${s.position})`) })),
    ultimos_eventos: r.timeline.slice(0, 15),
    incidentes: r.incidents.map((i) => `${i.number} · ${i.state} · ${i.description}`),
    como_destravar: r.fix && {
      correcoes: r.fix.items.map((f) => ({ titulo: f.title, situacao: f.status, passos: f.steps, robo: f.robot, problema: f.problem?.number, contorno: f.problem?.workaround })),
      historico: r.fix.history.map((h) => ({ chave: h.key, resolvidos_90d: h.resolved, pct_automacao: h.automatedPct, mediana_min: h.medianMin, solucoes: h.resolutions.map((g) => `${g.count}× ${g.text}`) })),
    },
  };
}

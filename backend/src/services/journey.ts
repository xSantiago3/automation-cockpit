import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snow } from '../clients/servicenow.js';
import { UpstreamError } from '../clients/http.js';
import { cached } from '../cache.js';
import { config } from '../config.js';
import { automationRe, fetchIncidents, FIELDS, localDayStart, MIN, parseSnow, toIncident, toSnow, TZ_OFFSET_MS, type Row } from './incidents.js';

/**
 * "Trabalho das Automações": os robôs registram cada ação como work note
 * "[<ROBOT_NOTE_TAG>][RPA][<robô>][<detalhe>] texto" no ServiceNow. Aqui isso vira:
 *  - o fluxo (timeline) de um incidente, junto com o histórico de auditoria (estado/atribuição);
 *  - um painel com o volume de trabalho dos robôs no período.
 */

/* ------------------------------------------------------------------ catálogo */

export const STAGES = ['Detecção', 'Triagem', 'Diagnóstico', 'Comunicação', 'Resolução', 'Encerramento'] as const;

interface RobotDef {
  label?: string;
  stage?: string;
  icon?: string;
  minutes?: number;
  desc?: string;
}
interface Catalog {
  default: RobotDef;
  robotUsers: string[];
  robots: Record<string, RobotDef>;
}

const CATALOG_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../config/robots.json');
// Relido a cada cálculo: editar o JSON não exige reiniciar o backend.
const loadCatalog = (): Catalog => JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));

function robotInfo(cat: Catalog, name: string) {
  const d = cat.robots[name] ?? Object.entries(cat.robots).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
  const def = cat.default;
  return {
    key: name,
    label: d?.label ?? name,
    stage: d?.stage ?? def.stage ?? 'Diagnóstico',
    icon: d?.icon ?? def.icon ?? 'bot',
    minutes: d?.minutes ?? def.minutes ?? 5,
    desc: d?.desc ?? '',
    known: Boolean(d),
  };
}

const robotUserRe = (cat: Catalog) => new RegExp(cat.robotUsers.join('|') || '$^', 'i');

/* ------------------------------------------------------------ notas de robô */

export type StepStatus = 'success' | 'checked' | 'failed' | 'info';

const TAG_RE = /^\s*((?:\[[^\]]*\]\s*)+)/;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ROBOT_TAG_RE = new RegExp(esc(config.robotTag), 'i');
const ROBOT_TAG_EXACT_RE = new RegExp(`^${esc(config.robotTag)}$`, 'i');

/** Mascara CPF/CNPJ/e-mail: o cockpit ainda não tem login. */
export const mask = (s: string) =>
  s
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '**.***.***/****-**')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '***.***.***-**')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '***@***');

export function parseAutomationNote(value: string) {
  const m = TAG_RE.exec(value);
  if (!m || !ROBOT_TAG_RE.test(m[1])) return null;
  const tags = [...m[1].matchAll(/\[([^\]]*)\]/g)].map((x) => x[1].trim());
  const rest = tags.filter((t) => !ROBOT_TAG_EXACT_RE.test(t) && !/^RPA$/i.test(t));
  const robot = rest[0] ?? 'Automação';
  let score: string | null = null;
  let code: string | null = null;
  let action: string | null = null;
  for (const t of rest.slice(1)) {
    const s = /^Score:\s*(.*)$/i.exec(t);
    if (s) score = s[1];
    else if (/^[A-Z]{2,8}\d{2,}$/.test(t)) code = t;
    else action = action ? `${action} · ${t}` : t;
  }
  const text = value.slice(m[0].length).replace(/^\s*-\s*/, '').trim();
  // Nota sem texto e sem score real (ex.: "[Score:xx]") é só um registro: não conta como resultado.
  const empty = !text && (!score || !/\d/.test(score));
  return { robot, action, code, score, text, status: empty ? ('info' as StepStatus) : noteStatus(text) };
}

function noteStatus(text: string): StepStatus {
  if (/falha (na|ao) execu|erro (ao|na) (executar|processar|integra)|exception|timeout|traceback/i.test(text)) return 'failed';
  if (/não foi possível|não possui|não foi identificad|nenhuma ação|sem necessidade|não encontr|❌/i.test(text)) return 'checked';
  return 'success';
}

/** Primeira linha útil do texto, para listas. */
const firstLine = (t: string) => mask(t.split('\n').map((l) => l.replace(/[*#>]/g, '').trim()).find(Boolean) ?? '').slice(0, 180);

/* ------------------------------------------------------------- fluxo (INC) */

type Kind = 'robot' | 'human' | 'system';

export interface Step {
  at: string;
  offsetMs: number;
  durationMs: number;
  kind: Kind;
  stage: string;
  title: string;
  subtitle?: string;
  actor: string;
  icon: string;
  status: StepStatus;
  text?: string;
  code?: string | null;
  score?: string | null;
  /** Minutos de analista poupados: só ações com resultado (status success). */
  minutesSaved?: number;
  /** Minutos que a ação valeria (catálogo), mesmo quando foi só verificação. */
  minutesEach?: number;
}

const STATE: Record<string, string> = { '1': 'Novo', '2': 'Em atendimento', '3': 'Em espera', '6': 'Resolvido', '7': 'Fechado', '8': 'Cancelado' };

interface Journal {
  element: string;
  sys_created_on: string;
  sys_created_by: string;
  value: string;
}
interface Audit {
  fieldname: string;
  oldvalue: string;
  newvalue: string;
  sys_created_on: string;
  user: string;
}

async function names(table: 'sys_user' | 'sys_user_group', ids: string[]) {
  const uniq = [...new Set(ids.filter((x) => /^[0-9a-f]{32}$/.test(x)))];
  if (!uniq.length) return new Map<string, string>();
  const r = await snow.get<{ result: { sys_id: string; name: string; user_name?: string }[] }>(`/api/now/table/${table}`, {
    sysparm_query: `sys_idIN${uniq.join(',')}`,
    sysparm_fields: table === 'sys_user' ? 'sys_id,name,user_name' : 'sys_id,name',
    sysparm_limit: uniq.length,
  });
  return new Map(r.result.map((u) => [u.sys_id, u.name || u.user_name || u.sys_id]));
}

export async function incidentJourney(number: string, force = false) {
  const num = number.trim().toUpperCase();
  if (!/^[A-Z]{2,6}\d{5,}$/.test(num)) throw new UpstreamError('ServiceNow', 400, `número de incidente inválido: ${number}`);
  return cached(`journey:${num}`, 2 * MIN, () => buildJourney(num), force);
}

async function buildJourney(num: string) {
  const cat = loadCatalog();
  const isRobotUser = robotUserRe(cat);

  const r = await snow.get<{ result: Row[] }>('/api/now/table/incident', {
    sysparm_query: `number=${num}`,
    sysparm_fields: `${FIELDS},close_notes,close_code,opened_by,cmdb_ci,u_support_type,subcategory`,
    sysparm_display_value: 'all',
    sysparm_exclude_reference_link: 'true',
    sysparm_limit: 1,
  });
  const row = r.result[0];
  if (!row) throw new UpstreamError('ServiceNow', 404, `incidente ${num} não encontrado`);
  const inc = toIncident(row);
  const disp = (f: string) => row[f]?.display_value ?? '';

  const [journal, audit] = await Promise.all([
    snow
      .get<{ result: Journal[] }>('/api/now/table/sys_journal_field', {
        sysparm_query: `element_id=${inc.sysId}^elementINwork_notes,comments^ORDERBYsys_created_on`,
        sysparm_fields: 'element,sys_created_on,sys_created_by,value',
        sysparm_limit: 300,
      })
      .then((x) => x.result),
    snow
      .get<{ result: Audit[] }>('/api/now/table/sys_audit', {
        sysparm_query: `tablename=incident^documentkey=${inc.sysId}^fieldnameINstate,assigned_to,assignment_group,priority^ORDERBYsys_created_on`,
        sysparm_fields: 'fieldname,oldvalue,newvalue,sys_created_on,user',
        sysparm_limit: 500,
      })
      .then((x) => x.result)
      .catch(() => [] as Audit[]), // sys_audit pode estar fora da ACL: o fluxo sai só com as notas.
  ]);

  const [users, groups] = await Promise.all([
    names('sys_user', audit.filter((a) => a.fieldname === 'assigned_to').map((a) => a.newvalue)),
    names('sys_user_group', audit.filter((a) => a.fieldname === 'assignment_group').map((a) => a.newvalue)),
  ]);

  type Raw = Omit<Step, 'offsetMs' | 'durationMs' | 'at'> & { t: number };
  const raw: Raw[] = [];
  const isAutoContact = /automatic|evento|monitor/i.test(inc.contactType);

  raw.push({
    t: inc.openedAt,
    kind: isAutoContact ? 'system' : isRobotUser.test(disp('opened_by')) ? 'robot' : 'human',
    stage: 'Detecção',
    title: 'Incidente aberto',
    subtitle: [inc.contactType, disp('cmdb_ci')].filter(Boolean).join(' · ') || undefined,
    actor: isAutoContact ? 'Evento automático' : isRobotUser.test(disp('opened_by')) ? disp('opened_by') : 'Usuário solicitante',
    icon: 'inbox',
    status: 'info',
    text: mask(inc.description),
  });

  for (const j of journal) {
    const t = parseSnow(j.sys_created_on);
    const note = parseAutomationNote(j.value);
    if (note) {
      const info = robotInfo(cat, note.robot);
      raw.push({
        t,
        kind: 'robot',
        stage: info.stage,
        title: note.action ? `${info.label} · ${note.action}` : info.label,
        subtitle: info.desc,
        actor: note.robot,
        icon: info.icon,
        status: note.status,
        text: mask(note.text).slice(0, 3000),
        code: note.code,
        score: note.score,
        minutesEach: info.minutes,
        minutesSaved: note.status === 'success' ? info.minutes : 0,
      });
    } else if (isRobotUser.test(j.sys_created_by)) {
      raw.push({ t, kind: 'robot', stage: 'Diagnóstico', title: 'Nota automática', actor: j.sys_created_by, icon: 'bot', status: 'info', text: mask(j.value).slice(0, 3000) });
    } else {
      raw.push({
        t,
        kind: 'human',
        stage: 'Diagnóstico',
        title: j.element === 'comments' ? 'Comentário ao solicitante' : 'Nota do analista',
        actor: 'Analista',
        icon: j.element === 'comments' ? 'message-square' : 'user',
        status: 'info',
        text: mask(j.value).slice(0, 3000),
      });
    }
  }

  for (const a of audit) {
    const t = parseSnow(a.sys_created_on);
    const robot = isRobotUser.test(a.user);
    const kind: Kind = robot ? 'robot' : a.user === 'system' ? 'system' : 'human';
    const actor = robot ? a.user : 'Analista';
    if (a.fieldname === 'state') {
      const to = STATE[a.newvalue] ?? a.newvalue;
      if (a.newvalue === '6' || a.newvalue === '7') continue; // resolução/fechamento entram abaixo, com mais contexto
      raw.push({ t, kind, stage: a.newvalue === '2' ? 'Triagem' : 'Diagnóstico', title: `Status: ${to}`, subtitle: a.oldvalue ? `de ${STATE[a.oldvalue] ?? a.oldvalue}` : undefined, actor, icon: 'activity', status: 'info' });
    } else if (a.fieldname === 'assigned_to' && a.newvalue) {
      const who = users.get(a.newvalue) ?? '';
      const toRobot = isRobotUser.test(who);
      raw.push({ t, kind, stage: 'Triagem', title: toRobot ? `Atribuído a ${who}` : 'Atribuído a um analista', actor, icon: 'user-check', status: 'info' });
    } else if (a.fieldname === 'assignment_group' && a.newvalue) {
      raw.push({ t, kind, stage: 'Triagem', title: 'Encaminhado ao grupo', subtitle: groups.get(a.newvalue) ?? undefined, actor, icon: 'users', status: 'info' });
    } else if (a.fieldname === 'priority' && a.oldvalue) {
      raw.push({ t, kind, stage: 'Triagem', title: `Prioridade alterada para ${a.newvalue}`, subtitle: `antes ${a.oldvalue}`, actor, icon: 'flag', status: 'info' });
    }
  }

  if (inc.resolvedAt != null) {
    raw.push({
      t: inc.resolvedAt,
      kind: inc.automated ? 'robot' : 'human',
      stage: 'Resolução',
      title: inc.automated ? 'Resolvido pela automação' : 'Resolvido',
      subtitle: [disp('close_code'), disp('u_support_type')].filter(Boolean).join(' · ') || undefined,
      actor: inc.automated ? inc.resolvedBy : 'Analista',
      icon: 'circle-check',
      status: 'success',
      text: mask(disp('close_notes')).slice(0, 3000) || undefined,
    });
  }
  if (inc.state === 'Closed' || inc.state === 'Fechado') {
    // O fechamento definitivo costuma ser automático (regra de N dias após a resolução).
    const closed = audit.find((a) => a.fieldname === 'state' && a.newvalue === '7');
    if (closed) raw.push({ t: parseSnow(closed.sys_created_on), kind: 'system', stage: 'Encerramento', title: 'Fechado', actor: isRobotUser.test(closed.user) ? closed.user : 'ServiceNow', icon: 'lock', status: 'success' });
  }

  raw.sort((a, b) => a.t - b.t);
  const end = inc.resolvedAt ?? Date.now();
  const steps: Step[] = raw.map((s, i) => {
    const next = raw[i + 1]?.t ?? s.t;
    const { t, ...rest } = s;
    return { ...rest, at: new Date(t).toISOString(), offsetMs: Math.max(0, t - inc.openedAt), durationMs: Math.max(0, next - t) };
  });

  const robotSteps = steps.filter((s) => s.kind === 'robot' && s.minutesEach != null);
  const humanSteps = steps.filter((s) => s.kind === 'human' && s.title !== 'Resolvido' && !/aberto/i.test(s.title));
  const baseline = await manualBaseline(inc.openedAt, inc.category).catch(() => null);

  return {
    incident: {
      number: inc.number,
      url: inc.url,
      description: mask(inc.description),
      client: inc.client,
      group: inc.group,
      category: inc.category,
      priority: inc.priority,
      state: inc.state,
      contactType: inc.contactType,
      openedAt: new Date(inc.openedAt).toISOString(),
      resolvedAt: inc.resolvedAt == null ? null : new Date(inc.resolvedAt).toISOString(),
      resolvedBy: inc.automated ? inc.resolvedBy : inc.resolvedAt ? 'Analista' : '',
      automated: inc.automated,
    },
    summary: {
      totalMs: Math.max(0, end - inc.openedAt),
      resolved: inc.resolvedAt != null,
      steps: steps.length,
      robotActions: robotSteps.length,
      robots: [...new Set(robotSteps.map((s) => s.actor))].length,
      humanActions: humanSteps.length,
      endToEnd: inc.automated && humanSteps.length === 0,
      minutesSaved: robotSteps.reduce((a, s) => a + (s.minutesSaved ?? 0), 0),
      baseline,
    },
    steps,
    stages: STAGES,
  };
}

/** Mediana do tempo de resolução dos incidentes MANUAIS da mesma categoria no mês do incidente. */
async function manualBaseline(openedAt: number, category: string) {
  const d = new Date(openedAt - TZ_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const from = localDayStart(y, m);
  const to = Math.min(m === 12 ? localDayStart(y + 1, 1) : localDayStart(y, m + 1), Date.now());
  const incs = await fetchIncidents({ from, to, includeAlerts: true });
  const durs = incs
    .filter((i) => !i.automated && i.durationMs != null && i.category === category)
    .map((i) => i.durationMs!)
    .sort((a, b) => a - b);
  if (durs.length < 5) return null;
  return { medianMin: Math.round(durs[Math.floor(durs.length / 2)] / MIN), sample: durs.length, category, month: `${String(m).padStart(2, '0')}/${y}` };
}

/* ------------------------------------------------------------------ busca */

export async function searchIncidents(q: string) {
  const s = q.trim().replace(/[\^=]/g, '');
  if (s.length < 3) return [];
  const query = /^INC\d{5,}$/i.test(s)
    ? `number=${s.toUpperCase()}`
    : `opened_at>=javascript:gs.daysAgoStart(365)^numberLIKE${s}^ORshort_descriptionLIKE${s}^ORDERBYDESCopened_at`;
  const r = await snow.get<{ result: Row[] }>('/api/now/table/incident', {
    sysparm_query: query,
    sysparm_fields: FIELDS,
    sysparm_display_value: 'all',
    sysparm_exclude_reference_link: 'true',
    sysparm_limit: 10,
  });
  return r.result.map(toIncident).map((i) => ({
    number: i.number,
    description: mask(i.description),
    client: i.client,
    state: i.state,
    openedAt: new Date(i.openedAt).toISOString(),
    automated: i.automated,
  }));
}

/* ----------------------------------------------------------------- painel */

interface NoteRow {
  value: string;
  sys_created_on: string;
  element_id: string;
}

const dayKey = (ms: number) => new Date(ms - TZ_OFFSET_MS).toISOString().slice(0, 10);

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>) {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

const MAX_NOTES = 20_000;

async function fetchNotes(from: number, to: number) {
  {
    const query = `name=incident^element=work_notes^valueLIKE${config.robotTag}^sys_created_on>=${toSnow(from)}^sys_created_on<${toSnow(to)}`;
    const st = await snow.get<{ result: { stats: { count: string } } }>('/api/now/stats/sys_journal_field', { sysparm_count: 'true', sysparm_query: query });
    const total = Math.min(Number(st.result.stats.count || 0), MAX_NOTES);
    const offsets = Array.from({ length: Math.ceil(total / 1000) }, (_, k) => k * 1000);
    const pages = await pool(offsets, 4, (offset) =>
      snow
        .get<{ result: NoteRow[] }>('/api/now/table/sys_journal_field', {
          sysparm_query: query + '^ORDERBYsys_created_on',
          sysparm_fields: 'value,sys_created_on,element_id',
          sysparm_limit: 1000,
          sysparm_offset: offset,
        })
        .then((r) => r.result),
    );
    return { rows: pages.flat(), truncated: Number(st.result.stats.count || 0) > MAX_NOTES };
  }
}

async function fetchIncidentMeta(ids: string[]) {
  {
    const chunks: string[][] = [];
    for (let k = 0; k < ids.length; k += 100) chunks.push(ids.slice(k, k + 100));
    const pages = await pool(chunks, 4, (chunk) =>
      snow
        .get<{ result: Row[] }>('/api/now/table/incident', {
          sysparm_query: `sys_idIN${chunk.join(',')}`,
          sysparm_fields: 'sys_id,number,short_description,company,state,resolved_by,resolved_at,opened_at',
          sysparm_display_value: 'all',
          sysparm_exclude_reference_link: 'true',
          sysparm_limit: chunk.length,
        })
        .then((r) => r.result),
    );
    const re = automationRe();
    return new Map(
      pages.flat().map((i) => [
        i.sys_id.value,
        {
          number: i.number?.value ?? '',
          description: i.short_description?.display_value ?? '',
          client: (i.company?.display_value ?? '').trim() || '(sem cliente)',
          resolvedByAutomation: Boolean(i.resolved_at?.value) && re.test(i.resolved_by?.display_value ?? ''),
          state: i.state?.display_value ?? '',
        },
      ]),
    );
  }
}

export async function automationShowcase(q: { days: number; clients?: string[] }, force = false) {
  return cached(`journey:showcase:${q.days}:${(q.clients ?? []).join('|')}`, 5 * MIN, () => buildShowcase(q), force);
}

async function buildShowcase(q: { days: number; clients?: string[] }) {
  const cat = loadCatalog();
  const to = Date.now();
  const todayStart = (() => {
    const d = new Date(to - TZ_OFFSET_MS);
    return localDayStart(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  })();
  const from = todayStart - (q.days - 1) * 86400_000;

  const { rows, truncated } = await fetchNotes(from, to);
  const ids = [...new Set(rows.map((r) => r.element_id))];
  const meta = await fetchIncidentMeta(ids);
  const wanted = q.clients?.length ? new Set(q.clients.map((c) => c.trim())) : null;

  type Agg = { key: string; label: string; stage: string; icon: string; desc: string; minutesEach: number; actions: number; incidents: Set<string>; success: number; checked: number; failed: number; logged: number };
  const robots = new Map<string, Agg>();
  const days = new Map<string, Record<string, number>>();
  const clients = new Map<string, { actions: number; incidents: Set<string> }>();
  const incidents = new Set<string>();
  const resolvedByAutomation = new Set<string>();
  const highlights = new Map<string, { number: string; description: string; client: string; at: string; actions: number }>();
  const feed: { number: string; client: string; at: string; robot: string; stage: string; icon: string; status: StepStatus; summary: string }[] = [];
  let actions = 0;
  let minutes = 0;

  for (const r of rows) {
    const m = meta.get(r.element_id);
    if (!m) continue;
    if (wanted && !wanted.has(m.client)) continue;
    const note = parseAutomationNote(r.value);
    if (!note) continue;
    const t = parseSnow(r.sys_created_on);
    const info = robotInfo(cat, note.robot);
    actions++;
    // Horas economizadas: só ações com resultado; verificações sem ação não contam.
    if (note.status === 'success') minutes += info.minutes;
    incidents.add(r.element_id);
    if (m.resolvedByAutomation) {
      resolvedByAutomation.add(r.element_id);
      const h = highlights.get(r.element_id) ?? { number: m.number, description: mask(m.description), client: m.client, at: '', actions: 0 };
      h.actions++;
      h.at = new Date(Math.max(t, h.at ? Date.parse(h.at) : 0)).toISOString();
      highlights.set(r.element_id, h);
    }

    const a = robots.get(info.key) ?? { key: info.key, label: info.label, stage: info.stage, icon: info.icon, desc: info.desc, minutesEach: info.minutes, actions: 0, incidents: new Set(), success: 0, checked: 0, failed: 0, logged: 0 };
    a.actions++;
    a.incidents.add(r.element_id);
    if (note.status === 'failed') a.failed++;
    else if (note.status === 'checked') a.checked++;
    else if (note.status === 'info') a.logged++;
    else a.success++;
    robots.set(info.key, a);

    const dk = dayKey(t);
    const d = days.get(dk) ?? {};
    d[info.stage] = (d[info.stage] ?? 0) + 1;
    days.set(dk, d);

    const c = clients.get(m.client) ?? { actions: 0, incidents: new Set() };
    c.actions++;
    c.incidents.add(r.element_id);
    clients.set(m.client, c);

    feed.push({ number: m.number, client: m.client, at: new Date(t).toISOString(), robot: note.action ? `${info.label} · ${note.action}` : info.label, stage: info.stage, icon: info.icon, status: note.status, summary: firstLine(note.text) || info.desc });
  }

  const series = [];
  for (let d = from; d < to; d += 86400_000) {
    const k = dayKey(d);
    series.push({ day: k, ...Object.fromEntries(STAGES.map((s) => [s, days.get(k)?.[s] ?? 0])) });
  }

  return {
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    days: q.days,
    truncated,
    kpis: {
      actions,
      incidents: incidents.size,
      robots: robots.size,
      resolvedByAutomation: resolvedByAutomation.size,
      minutesSaved: minutes,
      hoursSaved: Math.round(minutes / 6) / 10,
      perDay: Math.round((10 * actions) / q.days) / 10,
    },
    robots: [...robots.values()]
      .map((r) => ({ ...r, incidents: r.incidents.size, minutesSaved: r.success * r.minutesEach }))
      .sort((a, b) => b.actions - a.actions),
    stages: STAGES,
    series,
    clients: [...clients.entries()].map(([client, v]) => ({ client, actions: v.actions, incidents: v.incidents.size })).sort((a, b) => b.actions - a.actions).slice(0, 10),
    feed: feed.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30),
    highlights: [...highlights.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8),
    snowUrl: config.snow.url,
  };
}

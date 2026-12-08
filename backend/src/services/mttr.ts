import { snow } from '../clients/servicenow.js';
import { cached } from '../cache.js';
import { fetchIncidents, incidentRow, localDayStart, MIN, type Incident, type IncidentFilter } from './incidents.js';

export interface MttrQuery {
  year: number;
  month: number;
  clients?: string[];
  groups?: string[];
  priorities?: string[];
  includeAlerts?: boolean;
}

const monthRange = (y: number, m: number) => ({ from: localDayStart(y, m), to: m === 12 ? localDayStart(y + 1, 1) : localDayStart(y, m + 1) });
const prevMonth = (y: number, m: number) => (m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 });

function filterOf(q: MttrQuery, from: number, to: number): IncidentFilter {
  return { from, to: Math.min(to, Date.now()), clients: q.clients, groups: q.groups, priorities: q.priorities, includeAlerts: q.includeAlerts };
}

export function metrics(incs: Incident[]) {
  const resolved = incs.filter((i) => i.durationMs != null);
  const mttrMs = resolved.length ? resolved.reduce((a, i) => a + i.durationMs!, 0) / resolved.length : null;
  const automated = resolved.filter((i) => i.automated).length;
  const fcr = resolved.filter((i) => i.firstCall).length;
  return {
    total: incs.length,
    resolved: resolved.length,
    automated,
    manual: resolved.length - automated,
    mttrMin: mttrMs == null ? null : Math.round(mttrMs / MIN),
    fcrPct: resolved.length ? Math.round((1000 * fcr) / resolved.length) / 10 : null,
    automationPct: resolved.length ? Math.round((1000 * automated) / resolved.length) / 10 : null,
  };
}

const pctChange = (cur: number | null, prev: number | null) => (cur == null || prev == null || prev === 0 ? null : Math.round((1000 * (cur - prev)) / prev) / 10);

function fmtMin(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h}h ${m}min` : `${m}min`;
}

function insights(cur: ReturnType<typeof metrics>, prev: ReturnType<typeof metrics>) {
  const out: { tone: 'good' | 'bad' | 'neutral'; text: string }[] = [];
  const d = pctChange(cur.mttrMin, prev.mttrMin);
  if (d != null && cur.mttrMin != null && prev.mttrMin != null) {
    const diff = Math.abs(cur.mttrMin - prev.mttrMin);
    out.push(d <= 0 ? { tone: 'good', text: `MTTR melhorou ${Math.abs(d)}% (−${fmtMin(diff)})` } : { tone: 'bad', text: `MTTR piorou ${d}% (+${fmtMin(diff)})` });
  }
  if (cur.automationPct != null && prev.automationPct != null) {
    const pp = Math.round((cur.automationPct - prev.automationPct) * 10) / 10;
    out.push({ tone: pp > 0 ? 'good' : pp < 0 ? 'bad' : 'neutral', text: `Taxa de automação ${pp > 0 ? 'subiu' : pp < 0 ? 'caiu' : 'estável:'} ${Math.abs(pp)} p.p. (agora ${cur.automationPct}%)` });
  }
  if (cur.fcrPct != null && prev.fcrPct != null) {
    const pp = Math.round((cur.fcrPct - prev.fcrPct) * 10) / 10;
    out.push({ tone: pp > 0 ? 'good' : pp < 0 ? 'bad' : 'neutral', text: `FCR ${pp > 0 ? 'subiu' : pp < 0 ? 'caiu' : 'estável:'} ${Math.abs(pp)} p.p. (agora ${cur.fcrPct}%)` });
  }
  out.push({ tone: 'neutral', text: `${cur.automated} incidente(s) resolvido(s) automaticamente no período (volume isolado não indica melhora ou piora).` });
  return out;
}

function groupBy(incs: Incident[], key: (i: Incident) => string) {
  const m = new Map<string, Incident[]>();
  for (const i of incs) m.set(key(i), [...(m.get(key(i)) ?? []), i]);
  return m;
}

export async function summary(q: MttrQuery, force = false) {
  const cur = monthRange(q.year, q.month);
  const p = prevMonth(q.year, q.month);
  const prev = monthRange(p.y, p.m);
  const [curIncs, prevIncs] = await Promise.all([fetchIncidents(filterOf(q, cur.from, cur.to), force), fetchIncidents(filterOf(q, prev.from, prev.to), force)]);
  const c = metrics(curIncs);
  const pr = metrics(prevIncs);

  const cats = new Set([...curIncs, ...prevIncs].map((i) => i.category));
  const curByCat = groupBy(curIncs, (i) => i.category);
  const prevByCat = groupBy(prevIncs, (i) => i.category);
  const byCategory = [...cats]
    .map((category) => ({
      category,
      current: metrics(curByCat.get(category) ?? []).mttrMin,
      previous: metrics(prevByCat.get(category) ?? []).mttrMin,
      currentCount: curByCat.get(category)?.length ?? 0,
      previousCount: prevByCat.get(category)?.length ?? 0,
    }))
    .sort((a, b) => (b.current ?? 0) - (a.current ?? 0));

  const byOffender = [...groupBy(curIncs, (i) => i.offender)]
    .map(([offender, list]) => ({ offender, mttrMin: metrics(list).mttrMin, count: list.length }))
    .filter((x) => x.mttrMin != null)
    .sort((a, b) => b.mttrMin! - a.mttrMin!);

  return {
    current: { from: new Date(cur.from).toISOString(), to: new Date(cur.to - 1).toISOString(), ...c },
    previous: { from: new Date(prev.from).toISOString(), to: new Date(prev.to - 1).toISOString(), ...pr },
    changes: {
      mttrPct: pctChange(c.mttrMin, pr.mttrMin),
      fcrPp: c.fcrPct != null && pr.fcrPct != null ? Math.round((c.fcrPct - pr.fcrPct) * 10) / 10 : null,
      automationPp: c.automationPct != null && pr.automationPct != null ? Math.round((c.automationPct - pr.automationPct) * 10) / 10 : null,
      totalPct: pctChange(c.total, pr.total),
    },
    insights: insights(c, pr),
    byCategory,
    byOffender,
    updatedAt: new Date().toISOString(),
  };
}

/** Tendência do MTTR em blocos de 15 dias (ou mensais) com regressão linear. */
export async function trend(q: MttrQuery & { months: number; granularity: 'fortnight' | 'month' }) {
  const end = monthRange(q.year, q.month).to;
  let sy = q.year;
  let sm = q.month - q.months + 1;
  while (sm < 1) {
    sm += 12;
    sy--;
  }
  const start = localDayStart(sy, sm);
  const incs = await fetchIncidents(filterOf(q, start, end));

  const blocks: { label: string; from: number; to: number }[] = [];
  for (let y = sy, m = sm; localDayStart(y, m) < end; m === 12 ? ((m = 1), y++) : m++) {
    const mm = String(m).padStart(2, '0');
    const yy = String(y).slice(2);
    const next = m === 12 ? localDayStart(y + 1, 1) : localDayStart(y, m + 1);
    if (q.granularity === 'month') blocks.push({ label: `${mm}/${yy}`, from: localDayStart(y, m), to: next });
    else {
      blocks.push({ label: `01-15/${mm}/${yy}`, from: localDayStart(y, m, 1), to: localDayStart(y, m, 16) });
      blocks.push({ label: `16-fim/${mm}/${yy}`, from: localDayStart(y, m, 16), to: next });
    }
  }
  const now = Date.now();
  const points = blocks
    .filter((b) => b.from < now)
    .map((b) => {
      const list = incs.filter((i) => i.openedAt >= b.from && i.openedAt < b.to);
      const m = metrics(list);
      return { label: b.label, from: new Date(b.from).toISOString(), mttrMin: m.mttrMin, count: m.resolved };
    });

  // Regressão linear (mínimos quadrados) sobre os blocos com dado.
  const xs = points.map((_, i) => i).filter((i) => points[i].mttrMin != null);
  const n = xs.length;
  let slope = 0;
  let intercept = 0;
  if (n >= 2) {
    const ys = xs.map((i) => points[i].mttrMin!);
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
    slope = den ? xs.reduce((a, x, k) => a + (x - mx) * (ys[k] - my), 0) / den : 0;
    intercept = my - slope * mx;
  }
  return {
    points: points.map((p, i) => ({ ...p, trendMin: n >= 2 ? Math.max(0, Math.round(intercept + slope * i)) : null })),
    slopeMinPerBlock: Math.round(slope * 10) / 10,
  };
}

export type IncidentSelector =
  | { kind: 'all' | 'resolved' | 'automated' | 'fcr' }
  | { kind: 'category'; value: string }
  | { kind: 'offender'; value: string };

export async function incidentList(q: MttrQuery, period: 'current' | 'previous', sel: IncidentSelector) {
  const { y, m } = period === 'current' ? { y: q.year, m: q.month } : prevMonth(q.year, q.month);
  const r = monthRange(y, m);
  let incs = await fetchIncidents(filterOf(q, r.from, r.to));
  if (sel.kind === 'resolved') incs = incs.filter((i) => i.durationMs != null);
  if (sel.kind === 'automated') incs = incs.filter((i) => i.automated);
  if (sel.kind === 'fcr') incs = incs.filter((i) => i.firstCall);
  if (sel.kind === 'category') incs = incs.filter((i) => i.category === sel.value && i.durationMs != null);
  if (sel.kind === 'offender') incs = incs.filter((i) => i.offender === sel.value && i.durationMs != null);
  return incs.sort((a, b) => (b.durationMs ?? -1) - (a.durationMs ?? -1)).map(incidentRow);
}

/** Grupos de atribuição e prioridades com incidentes no último ano (para os filtros). */
export function options() {
  return cached('mttr:options', 30 * 60_000, async () => {
    const stats = async (group: string) => {
      const r = await snow.get<{ result: { stats: { count: string }; groupby_fields: { value: string; display_value: string }[] }[] }>('/api/now/stats/incident', {
        sysparm_count: 'true',
        sysparm_group_by: group,
        sysparm_display_value: 'all',
        sysparm_query: 'opened_at>=javascript:gs.daysAgoStart(365)^state!=8',
      });
      return r.result
        .map((x) => ({ value: x.groupby_fields[0]?.value, label: x.groupby_fields[0]?.display_value, count: Number(x.stats.count) }))
        .filter((x) => x.value);
    };
    const [groups, priorities] = await Promise.all([stats('assignment_group'), stats('priority')]);
    return {
      groups: groups.map((g) => ({ name: g.label, count: g.count })).sort((a, b) => a.name.localeCompare(b.name)),
      priorities: priorities.map((p) => ({ value: p.value, label: p.label })).sort((a, b) => a.value.localeCompare(b.value)),
    };
  });
}

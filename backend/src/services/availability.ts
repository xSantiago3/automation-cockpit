import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snow } from '../clients/servicenow.js';
import { cached } from '../cache.js';
import { config } from '../config.js';
import { listClients } from './snowClients.js';

/* ------------------------------------------------------------------ config */

interface Window {
  days: number[];
  start: string; // "HH:MM"
  end: string; // "HH:MM" ("24:00" = fim do dia)
}
interface Schedule {
  label: string;
  windows: Window[];
}
interface AvailabilityConfig {
  default: Schedule;
  clients: Record<string, Schedule>;
  thresholds: { green: number; amber: number };
  partialWeight: number;
}

const CONFIG_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../config/availability.json');

function loadConfig(): AvailabilityConfig {
  // Relido a cada cálculo: editar o JSON não exige reiniciar o backend.
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

const scheduleFor = (cfg: AvailabilityConfig, client: string) => cfg.clients[client] ?? cfg.default;

/* -------------------------------------------------------------- tempo (BRT) */

// America/Sao_Paulo não tem horário de verão desde 2019: UTC-3 fixo.
const TZ_OFFSET_MS = 3 * 3600_000;
const MIN = 60_000;
const DAY = 24 * 3600_000;

/** 00:00 BRT do dia (y, m 1-12, d) em ms UTC. */
const localDayStart = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) + TZ_OFFSET_MS;
const localWeekday = (ms: number) => new Date(ms - TZ_OFFSET_MS).getUTCDay();
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const hm = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return (h * 60 + (m || 0)) * MIN;
};

/** "YYYY-MM-DD HH:MM:SS" (UTC, valor bruto da Table API) -> ms. */
const parseSnow = (v: string | undefined) => (v ? Date.parse(v.replace(' ', 'T') + 'Z') : NaN);

/* --------------------------------------------------------------- intervalos */

type Interval = [number, number];

function merge(list: Interval[]): Interval[] {
  const s = list.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Interval[] = [];
  for (const [a, b] of s) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

function intersect(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const lo = Math.max(a[i][0], b[j][0]);
    const hi = Math.min(a[i][1], b[j][1]);
    if (hi > lo) out.push([lo, hi]);
    if (a[i][1] < b[j][1]) i++;
    else j++;
  }
  return out;
}

function subtract(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const [s, e] of a) {
    let cur = s;
    for (const [bs, be] of b) {
      if (be <= cur || bs >= e) continue;
      if (bs > cur) out.push([cur, bs]);
      cur = Math.max(cur, be);
      if (cur >= e) break;
    }
    if (cur < e) out.push([cur, e]);
  }
  return out;
}

const total = (list: Interval[]) => list.reduce((acc, [a, b]) => acc + (b - a), 0);

/** Janelas de operação do cliente entre [from, to). */
function operatingIntervals(schedule: Schedule, from: number, to: number): Interval[] {
  const out: Interval[] = [];
  const first = new Date(from - TZ_OFFSET_MS);
  let day = localDayStart(first.getUTCFullYear(), first.getUTCMonth() + 1, first.getUTCDate());
  for (; day < to; day += DAY) {
    const wd = localWeekday(day);
    for (const w of schedule.windows) {
      if (w.days.includes(wd)) out.push([Math.max(day + hm(w.start), from), Math.min(day + hm(w.end), to)]);
    }
  }
  return merge(out);
}

/* --------------------------------------------------------------- incidentes */

export interface AvailabilityIncident {
  number: string;
  sysId: string;
  url: string;
  description: string;
  priority: string;
  client: string;
  group: string;
  offender: string;
  availability: 'total' | 'partial';
  start: number;
  end: number;
  /** Início ou fim vieram de abertura/resolução (sem u_unavailability_*). */
  estimated: boolean;
  active: boolean;
}

type Field = { value: string; display_value: string };
type Row = Record<string, Field>;

const FIELDS = [
  'sys_id', 'number', 'short_description', 'priority', 'company', 'assignment_group', 'u_offender', 'u_availability',
  'u_unavailability_start_time', 'u_unavailability_end_time', 'opened_at', 'resolved_at', 'active',
].join(',');

async function fetchYear(year: number): Promise<AvailabilityIncident[]> {
  const from = `${year - 1}-12-01 03:00:00`;
  const to = `${year + 1}-01-01 03:00:00`;
  const query = `u_availabilityINpartial_unavailability,total_unavailability^opened_at>=${from}^opened_at<${to}^ORDERBYopened_at`;
  const out: AvailabilityIncident[] = [];
  const now = Date.now();
  for (let offset = 0; offset < 50_000; offset += 1000) {
    const r = await snow.get<{ result: Row[] }>('/api/now/table/incident', {
      sysparm_query: query,
      sysparm_fields: FIELDS,
      sysparm_display_value: 'all',
      sysparm_exclude_reference_link: 'true',
      sysparm_limit: 1000,
      sysparm_offset: offset,
    });
    for (const i of r.result) {
      const startRaw = parseSnow(i.u_unavailability_start_time?.value);
      const endRaw = parseSnow(i.u_unavailability_end_time?.value);
      const opened = parseSnow(i.opened_at?.value);
      const resolved = parseSnow(i.resolved_at?.value);
      // `active` continua true em incidentes Resolvidos (só vira false no Fechamento).
      const active = i.active?.value === 'true' && !Number.isFinite(resolved);
      const start = Number.isFinite(startRaw) ? startRaw : opened;
      const end = Number.isFinite(endRaw) ? endRaw : Number.isFinite(resolved) ? resolved : active ? now : NaN;
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      out.push({
        number: i.number.value,
        sysId: i.sys_id.value,
        url: `${config.snow.url}/nav_to.do?uri=incident.do?sys_id=${i.sys_id.value}`,
        description: i.short_description?.display_value ?? '',
        priority: i.priority?.display_value ?? '',
        client: (i.company?.display_value ?? '').trim() || '(sem cliente)',
        group: i.assignment_group?.display_value ?? '',
        offender: i.u_offender?.display_value || 'N/A',
        availability: i.u_availability.value === 'total_unavailability' ? 'total' : 'partial',
        start,
        end,
        estimated: !Number.isFinite(startRaw) || !Number.isFinite(endRaw),
        active,
      });
    }
    if (r.result.length < 1000) break;
  }
  return out;
}

const incidentsOfYear = (year: number, force = false) => cached(`availability:${year}`, 5 * 60_000, () => fetchYear(year), force);

/* ------------------------------------------------------------------ cálculo */

function downtime(incs: AvailabilityIncident[], op: Interval[], partialWeight: number) {
  const totalIv = merge(incs.filter((i) => i.availability === 'total').map((i) => [i.start, i.end] as Interval));
  const partialIv = merge(incs.filter((i) => i.availability === 'partial').map((i) => [i.start, i.end] as Interval));
  if (partialWeight >= 1) return total(intersect(merge([...totalIv, ...partialIv]), op));
  return total(intersect(totalIv, op)) + partialWeight * total(intersect(subtract(partialIv, totalIv), op));
}

function status(pct: number | null, cfg: AvailabilityConfig) {
  if (pct == null) return 'none';
  return pct >= cfg.thresholds.green ? 'green' : pct >= cfg.thresholds.amber ? 'amber' : 'red';
}

/** Métricas de um cliente em [from, to). */
function measure(incs: AvailabilityIncident[], schedule: Schedule, from: number, to: number, cfg: AvailabilityConfig) {
  if (to <= from) return { opMs: 0, downMs: 0, pct: null as number | null };
  const op = operatingIntervals(schedule, from, to);
  const opMs = total(op);
  const downMs = downtime(incs.filter((i) => i.end > from && i.start < to), op, cfg.partialWeight);
  return { opMs, downMs, pct: opMs ? 100 * (1 - downMs / opMs) : null };
}

const round = (n: number | null) => (n == null ? null : Math.round(n * 100) / 100);

async function rowsClients(selected: string[] | undefined) {
  const names = selected?.length ? selected : (await listClients()).map((c) => c.name);
  return [...new Set(names)];
}

export async function monthly(year: number, month: number, selected?: string[], force = false) {
  const cfg = loadConfig();
  const now = Date.now();
  const mStart = localDayStart(year, month, 1);
  const mEnd = Math.min(month === 12 ? localDayStart(year + 1, 1, 1) : localDayStart(year, month + 1, 1), now);
  const yStart = localDayStart(year, 1, 1);
  const yEnd = Math.min(localDayStart(year + 1, 1, 1), now);

  const all = await incidentsOfYear(year, force);
  const clients = await rowsClients(selected);
  const nDays = daysInMonth(year, month);

  let sumOp = 0;
  let sumDown = 0;
  const rows = clients.map((client) => {
    const schedule = scheduleFor(cfg, client);
    const incs = all.filter((i) => i.client === client);
    const m = measure(incs, schedule, mStart, mEnd, cfg);
    const y = measure(incs, schedule, yStart, yEnd, cfg);
    sumOp += m.opMs;
    sumDown += m.downMs;
    const monthIncs = incs.filter((i) => i.end > mStart && i.start < mEnd);

    const days = Array.from({ length: nDays }, (_, k) => {
      const dStart = localDayStart(year, month, k + 1);
      const dEnd = Math.min(dStart + DAY, now);
      if (dStart >= now) return { day: k + 1, state: 'future' as const, downMin: 0, opMin: 0, incidents: 0 };
      const dayIncs = monthIncs.filter((i) => i.end > dStart && i.start < dEnd);
      const d = measure(dayIncs, schedule, dStart, dEnd, cfg);
      const state = d.downMs <= 0 ? 'ok' : dayIncs.some((i) => !i.estimated) ? 'impact' : 'estimated';
      // opMin = minutos dentro do horário de operação no dia: base da barra proporcional.
      return { day: k + 1, state, downMin: Math.round(d.downMs / MIN), opMin: Math.round(d.opMs / MIN), incidents: dayIncs.length };
    });

    return {
      client,
      offenders: [...new Set(monthIncs.map((i) => i.offender))].sort(),
      hours: schedule.label,
      operationalPct: round(m.pct),
      impactPct: m.pct == null ? null : round(100 - m.pct),
      downtimeMin: Math.round(m.downMs / MIN),
      incidents: monthIncs.length,
      status: status(m.pct, cfg),
      annualPct: round(y.pct),
      annualStatus: status(y.pct, cfg),
      days,
    };
  });

  rows.sort((a, b) => (a.operationalPct ?? 101) - (b.operationalPct ?? 101) || a.client.localeCompare(b.client, 'pt-BR'));
  const overall = sumOp ? 100 * (1 - sumDown / sumOp) : null;
  return { year, month, thresholds: cfg.thresholds, partialWeight: cfg.partialWeight, overallPct: round(overall), overallStatus: status(overall, cfg), updatedAt: new Date().toISOString(), rows };
}

export async function annual(year: number, selected?: string[], force = false) {
  const cfg = loadConfig();
  const now = Date.now();
  const all = await incidentsOfYear(year, force);
  const clients = await rowsClients(selected);
  const lastMonth = new Date(now - TZ_OFFSET_MS).getUTCFullYear() === year ? new Date(now - TZ_OFFSET_MS).getUTCMonth() + 1 : 12;
  const months = Array.from({ length: lastMonth }, (_, k) => k + 1);

  const rows = clients.map((client) => {
    const schedule = scheduleFor(cfg, client);
    const incs = all.filter((i) => i.client === client);
    let op = 0;
    let down = 0;
    const perMonth = months.map((m) => {
      const from = localDayStart(year, m, 1);
      const to = Math.min(m === 12 ? localDayStart(year + 1, 1, 1) : localDayStart(year, m + 1, 1), now);
      const r = measure(incs, schedule, from, to, cfg);
      op += r.opMs;
      down += r.downMs;
      return { month: m, pct: round(r.pct), status: status(r.pct, cfg) };
    });
    const pct = op ? 100 * (1 - down / op) : null;
    return { client, months: perMonth, annualPct: round(pct), status: status(pct, cfg) };
  });
  rows.sort((a, b) => (a.annualPct ?? 101) - (b.annualPct ?? 101) || a.client.localeCompare(b.client, 'pt-BR'));
  return { year, months, thresholds: cfg.thresholds, partialWeight: cfg.partialWeight, updatedAt: new Date().toISOString(), rows };
}

/** Incidentes de um cliente que tocam o dia (y-m-d). */
export async function dayIncidents(year: number, month: number, day: number, client: string) {
  const dStart = localDayStart(year, month, day);
  const dEnd = dStart + DAY;
  const all = await incidentsOfYear(year);
  return all
    .filter((i) => i.client === client && i.end > dStart && i.start < dEnd)
    .sort((a, b) => a.start - b.start)
    .map((i) => ({ ...i, start: new Date(i.start).toISOString(), end: new Date(i.end).toISOString(), durationMin: Math.round((i.end - i.start) / MIN) }));
}

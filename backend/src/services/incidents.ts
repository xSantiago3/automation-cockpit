import { snow } from '../clients/servicenow.js';
import { cached } from '../cache.js';
import { config } from '../config.js';
import { resolveClientIds } from './snowClients.js';

/** Fuso de referência: America/Sao_Paulo (UTC-3 fixo desde 2019). */
export const TZ_OFFSET_MS = 3 * 3600_000;
export const MIN = 60_000;

/** 00:00 BRT de (y, m 1-12, d) em ms UTC. */
export const localDayStart = (y: number, m: number, d = 1) => Date.UTC(y, m - 1, d) + TZ_OFFSET_MS;
/** ms UTC -> "YYYY-MM-DD HH:MM:SS" UTC (formato das encoded queries da Table API). */
export const toSnow = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
/** Valor bruto UTC da Table API -> ms. Durações vêm como "1970-01-01 HH:MM:SS" e viram ms de duração. */
export const parseSnow = (v: string | undefined) => (v ? Date.parse(v.replace(' ', 'T') + 'Z') : NaN);

export interface Incident {
  number: string;
  sysId: string;
  url: string;
  description: string;
  priority: string;
  priorityValue: string;
  client: string;
  group: string;
  category: string;
  offender: string;
  contactType: string;
  state: string;
  openedAt: number;
  impactStart: number | null;
  impactEnd: number | null;
  resolvedAt: number | null;
  /** Duração aberto -> resolvido (ms), de calendar_duration ou das datas. */
  durationMs: number | null;
  reassignments: number;
  resolvedBy: string;
  automated: boolean;
  firstCall: boolean;
}

export interface IncidentFilter {
  from: number;
  to: number;
  clients?: string[];
  groups?: string[];
  priorities?: string[];
  /** Inclui eventos automáticos de monitoração (contact_type = automatic_event). */
  includeAlerts?: boolean;
}

type Field = { value: string; display_value: string };
export type Row = Record<string, Field>;

export const FIELDS = [
  'sys_id', 'number', 'short_description', 'priority', 'company', 'assignment_group', 'category', 'u_offender', 'contact_type', 'state',
  'opened_at', 'resolved_at', 'calendar_duration', 'reassignment_count', 'resolved_by', 'u_unavailability_start_time', 'u_unavailability_end_time',
].join(',');

export const automationRe = () => new RegExp(process.env.SNOW_AUTOMATION_RESOLVER || 'Automation Assistant', 'i');

export function toIncident(i: Row): Incident {
  const opened = parseSnow(i.opened_at?.value);
  const resolved = parseSnow(i.resolved_at?.value);
  const cal = parseSnow(i.calendar_duration?.value);
  const durationMs = Number.isFinite(cal) && cal > 0 ? cal : Number.isFinite(resolved) ? resolved - opened : null;
  const resolvedBy = i.resolved_by?.display_value ?? '';
  const reassignments = Number(i.reassignment_count?.value || 0);
  const s = parseSnow(i.u_unavailability_start_time?.value);
  const e = parseSnow(i.u_unavailability_end_time?.value);
  return {
    number: i.number.value,
    sysId: i.sys_id.value,
    url: `${config.snow.url}/nav_to.do?uri=incident.do?sys_id=${i.sys_id.value}`,
    description: i.short_description?.display_value ?? '',
    priority: i.priority?.display_value ?? '',
    priorityValue: i.priority?.value ?? '',
    client: (i.company?.display_value ?? '').trim() || '(sem cliente)',
    group: i.assignment_group?.display_value || '(sem grupo)',
    category: i.category?.display_value || 'Sem Categoria',
    offender: i.u_offender?.display_value || 'Não informado',
    contactType: i.contact_type?.display_value ?? '',
    state: i.state?.display_value ?? '',
    openedAt: opened,
    impactStart: Number.isFinite(s) ? s : null,
    impactEnd: Number.isFinite(e) ? e : null,
    resolvedAt: Number.isFinite(resolved) ? resolved : null,
    durationMs: Number.isFinite(resolved) && durationMs != null && durationMs >= 0 ? durationMs : null,
    reassignments,
    resolvedBy,
    automated: Number.isFinite(resolved) && automationRe().test(resolvedBy),
    firstCall: Number.isFinite(resolved) && reassignments === 0,
  };
}

/** Incidentes abertos em [from, to), sem cancelados, com os filtros aplicados no ServiceNow. */
export async function fetchIncidents(f: IncidentFilter, force = false): Promise<Incident[]> {
  const key = `incidents:${JSON.stringify(f)}`;
  return cached(
    key,
    5 * 60_000,
    async () => {
      const parts = [`opened_at>=${toSnow(f.from)}`, `opened_at<${toSnow(f.to)}`, 'state!=8'];
      const ids = await resolveClientIds(f.clients);
      if (ids) parts.push(ids.length ? `companyIN${ids.join(',')}` : 'company=__nenhum__');
      if (f.groups?.length) parts.push(`assignment_group.nameIN${f.groups.join(',')}`);
      if (f.priorities?.length) parts.push(`priorityIN${f.priorities.join(',')}`);
      if (!f.includeAlerts) parts.push('contact_type!=automatic_event^ORcontact_typeISEMPTY');
      const query = parts.join('^') + '^ORDERBYopened_at';
      const out: Incident[] = [];
      for (let offset = 0; offset < 100_000; offset += 1000) {
        const r = await snow.get<{ result: Row[] }>('/api/now/table/incident', {
          sysparm_query: query,
          sysparm_fields: FIELDS,
          sysparm_display_value: 'all',
          sysparm_exclude_reference_link: 'true',
          sysparm_limit: 1000,
          sysparm_offset: offset,
        });
        out.push(...r.result.map(toIncident));
        if (r.result.length < 1000) break;
      }
      return out;
    },
    force,
  );
}

/** Versão serializável para listas na UI. */
export function incidentRow(i: Incident) {
  const iso = (ms: number | null) => (ms == null || !Number.isFinite(ms) ? null : new Date(ms).toISOString());
  return {
    number: i.number,
    url: i.url,
    description: i.description,
    priority: i.priority,
    client: i.client,
    group: i.group,
    category: i.category,
    offender: i.offender,
    state: i.state,
    openedAt: iso(i.openedAt),
    impactStart: iso(i.impactStart),
    impactEnd: iso(i.impactEnd),
    resolvedAt: iso(i.resolvedAt),
    durationMin: i.durationMs == null ? null : Math.round(i.durationMs / MIN),
    resolvedBy: i.resolvedBy,
    automated: i.automated,
    firstCall: i.firstCall,
    reassignments: i.reassignments,
  };
}

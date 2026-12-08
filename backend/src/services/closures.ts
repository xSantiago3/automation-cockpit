import { snow } from '../clients/servicenow.js';
import { cached } from '../cache.js';
import { localDayStart, toSnow } from './incidents.js';
import { resolveClientIds } from './snowClients.js';

interface StatsRow {
  stats: { count: string };
  groupby_fields: { field: string; value: string; display_value: string }[];
}

const automationRe = () => new RegExp(process.env.SNOW_AUTOMATION_RESOLVER || 'Automation Assistant', 'i');
const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

/**
 * Incidentes resolvidos por mês (12 meses), separados em alertas (contact_type = automatic_event)
 * x incidentes e automatizado (resolved_by = usuário de automação) x manual.
 */
export function closures(clients: string[] | undefined, force = false) {
  return cached(
    `closures:${clients?.join('|') ?? '*'}`,
    30 * 60_000,
    async () => {
      const ids = await resolveClientIds(clients);
      const now = new Date(Date.now() - 3 * 3600_000);
      const months: { y: number; m: number }[] = [];
      for (let k = 11; k >= 0; k--) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1));
        months.push({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 });
      }
      const rows = await Promise.all(
        months.map(async ({ y, m }) => {
          const from = localDayStart(y, m);
          const to = m === 12 ? localDayStart(y + 1, 1) : localDayStart(y, m + 1);
          const parts = [`resolved_at>=${toSnow(from)}`, `resolved_at<${toSnow(to)}`, 'state!=8'];
          if (ids) parts.push(ids.length ? `companyIN${ids.join(',')}` : 'company=__nenhum__');
          const r = await snow.get<{ result: StatsRow[] }>('/api/now/stats/incident', {
            sysparm_count: 'true',
            sysparm_group_by: 'contact_type,resolved_by',
            sysparm_display_value: 'all',
            sysparm_query: parts.join('^'),
          });
          const acc = { alerts: { automated: 0, manual: 0 }, incidents: { automated: 0, manual: 0 } };
          for (const row of r.result) {
            const ct = row.groupby_fields.find((f) => f.field === 'contact_type')?.value;
            const by = row.groupby_fields.find((f) => f.field === 'resolved_by')?.display_value ?? '';
            const bucket = ct === 'automatic_event' ? acc.alerts : acc.incidents;
            if (automationRe().test(by)) bucket.automated += Number(row.stats.count);
            else bucket.manual += Number(row.stats.count);
          }
          return {
            label: `${MONTHS[m - 1]}/${String(y).slice(2)}`,
            all: { automated: acc.alerts.automated + acc.incidents.automated, manual: acc.alerts.manual + acc.incidents.manual },
            ...acc,
          };
        }),
      );
      return { months: rows, updatedAt: new Date().toISOString() };
    },
    force,
  );
}

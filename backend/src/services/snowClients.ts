import { snow } from '../clients/servicenow.js';
import { cached } from '../cache.js';

export interface ClientOption {
  name: string;
  /** sys_ids de company com esse nome (uma instância pode ter cadastros duplicados com o mesmo nome). */
  ids: string[];
  incidents: number;
}

interface StatsRow {
  stats: { count: string };
  groupby_fields: { field: string; value: string; display_value: string }[];
}

/** Clientes (company) com incidentes no último ano, agrupados por nome. */
export function listClients(): Promise<ClientOption[]> {
  return cached('snow:clients', 30 * 60_000, async () => {
    const r = await snow.get<{ result: StatsRow[] }>('/api/now/stats/incident', {
      sysparm_count: 'true',
      sysparm_group_by: 'company',
      sysparm_display_value: 'all',
      sysparm_query: 'sys_created_on>=javascript:gs.daysAgoStart(365)^companyISNOTEMPTY',
    });
    const byName = new Map<string, ClientOption>();
    for (const row of r.result) {
      const f = row.groupby_fields[0];
      const name = (f?.display_value || '').trim();
      if (!name || !f.value) continue;
      const cur = byName.get(name) ?? { name, ids: [], incidents: 0 };
      cur.ids.push(f.value);
      cur.incidents += Number(row.stats.count);
      byName.set(name, cur);
    }
    return [...byName.values()].sort((a, b) => b.incidents - a.incidents);
  });
}

/** Nomes selecionados -> sys_ids. Vazio = todos. */
export async function resolveClientIds(names: string[] | undefined): Promise<string[] | null> {
  if (!names?.length) return null;
  const all = await listClients();
  return all.filter((c) => names.includes(c.name)).flatMap((c) => c.ids);
}

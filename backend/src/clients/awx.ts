import { config } from '../config.js';
import { createClient } from './http.js';

export const awx = createClient('AWX', config.awx.url, { Authorization: `Bearer ${config.awx.token}` });

export interface AwxList<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

/** Percorre todas as páginas de um endpoint de listagem do AWX. */
export async function awxGetAll<T>(path: string, query: Record<string, string | number | undefined> = {}, maxPages = 20): Promise<T[]> {
  const out: T[] = [];
  let page = 1;
  while (page <= maxPages) {
    const data = await awx.get<AwxList<T>>(path, { page_size: 200, ...query, page });
    out.push(...data.results);
    if (!data.next) break;
    page++;
  }
  return out;
}

export async function ping() {
  const me = await awx.get<AwxList<{ username: string }>>('/api/v2/me/');
  return `autenticado como ${me.results[0]?.username ?? '?'}`;
}

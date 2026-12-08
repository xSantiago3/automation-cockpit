import 'dotenv/config';
import { createClient, UpstreamError, type HttpClient } from './http.js';

/**
 * Um tenant Dynatrace por cliente. Cada bloco no .env vira um tenant:
 *   DT_CLIENTE_A_URL=https://<env>.apps.dynatrace.com   (plataforma, token dt0s16) ou https://<env>.live.dynatrace.com (clássica, token dt0c01)
 *   DT_TOKEN=dt0c01....                            (um token para todos; escopos problems.read, metrics.read, entities.read)
 *   DT_CLIENTE_A_TOKEN=...                         (opcional: sobrescreve o DT_TOKEN só para esse tenant)
 *   DT_CLIENTE_A_CLIENTS=Cliente A                 (company do ServiceNow; vários separados por |)
 * Blocos com URL vazia são ignorados. DT_TENANTS (opcional) restringe quais ids usar.
 * Sem DT_<ID>_CLIENTS o tenant é "compartilhado": vale para qualquer cliente, filtrando pelo nome.
 * Compatível com o formato antigo DT_URL / DT_TOKEN (vira o tenant "default").
 */
export interface DtTenant {
  id: string;
  url: string;
  hasToken: boolean;
  /**
   * platform: URL *.apps.dynatrace.com + token de plataforma (dt0s16…, Bearer). Problems vêm do Grail via DQL;
   *           a API clássica passa por /platform/classic/environment-api (precisa dos escopos environment-api:*).
   * classic:  URL *.live.dynatrace.com + Access Token (dt0c01…, Api-Token).
   */
  mode: 'platform' | 'classic';
  /** Clientes atendidos por este tenant; vazio = qualquer cliente. */
  clients: string[];
  /** API clássica v2 (paths /api/v2/...). */
  client: HttpClient;
  /** Executa uma consulta DQL (somente modo platform). */
  dql: <T = Record<string, unknown>>(query: string, timeframeHours?: number) => Promise<T[]>;
}

const env = (k: string) => (process.env[k] ?? '').trim();
const stripSlash = (u: string) => u.replace(/\/+$/, '');

function build(id: string, rawUrl: string, token: string, clients: string): DtTenant {
  const url = stripSlash(rawUrl);
  const mode = /\.apps\.dynatrace\.com/i.test(url) || token.startsWith('dt0s16') ? 'platform' : 'classic';
  const auth = { Authorization: mode === 'platform' ? `Bearer ${token}` : `Api-Token ${token}` };
  // Sem token o tenant fica "não configurado" (evita 401 em toda chamada).
  const base = token ? url : '';
  const raw = createClient(`Dynatrace ${id}`, base && mode === 'platform' ? `${base}/platform/classic/environment-api` : base, auth);
  const classic: HttpClient =
    mode === 'platform'
      ? {
          configured: raw.configured,
          get: (p, q) => raw.get(p.replace(/^\/api/, ''), q),
          getText: (p, q) => raw.getText(p.replace(/^\/api/, ''), q),
          post: (p, b) => raw.post(p.replace(/^\/api/, ''), b),
        }
      : raw;
  const grail = createClient(`Dynatrace ${id}`, base, auth, 60000);

  async function dql<T>(query: string): Promise<T[]> {
    if (mode !== 'platform') throw new UpstreamError(`Dynatrace ${id}`, 501, 'DQL exige URL *.apps.dynatrace.com com token de plataforma');
    type R = { state: string; requestToken?: string; result?: { records: T[] } };
    let r = await grail.post<R>('/platform/storage/query/v1/query:execute', { query, requestTimeoutMilliseconds: 30000, maxResultRecords: 1000 });
    for (let i = 0; r.state !== 'SUCCEEDED' && r.requestToken && i < 20; i++) {
      await new Promise((ok) => setTimeout(ok, 500));
      r = await grail.get<R>('/platform/storage/query/v1/query:poll', { 'request-token': r.requestToken, 'request-timeout-milliseconds': 5000 });
    }
    if (r.state !== 'SUCCEEDED') throw new UpstreamError(`Dynatrace ${id}`, 504, `consulta DQL não concluiu (${r.state})`);
    return r.result?.records ?? [];
  }

  return { id, url, hasToken: Boolean(token), mode, clients: clients.split('|').map((c) => c.trim()).filter(Boolean), client: classic, dql };
}

const explicit = env('DT_TENANTS').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const discovered = Object.keys(process.env)
  .map((k) => /^DT_([A-Z0-9_]+)_URL$/.exec(k)?.[1])
  .filter((id): id is string => Boolean(id) && Boolean(env(`DT_${id}_URL`)))
  .map((id) => id.toLowerCase());
const ids = explicit.length ? explicit : discovered.sort();
export const tenants: DtTenant[] = ids.length
  ? ids.map((id) => {
      const p = `DT_${id.toUpperCase()}_`;
      return build(id, env(p + 'URL'), env(p + 'TOKEN') || env('DT_TOKEN'), env(p + 'CLIENTS'));
    })
  : env('DT_URL')
    ? [build('default', env('DT_URL'), env('DT_TOKEN'), '')]
    : [];

/** Tenants com URL + token. */
export const active = () => tenants.filter((t) => t.client.configured);
export const dtConfigured = () => active().length > 0;

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Tenants que monitoram o cliente (os mapeados explicitamente; se nenhum, os sem mapeamento). */
export function tenantsFor(client?: string) {
  const list = active();
  if (!client) return list;
  const mapped = list.filter((t) => t.clients.some((c) => norm(c) === norm(client)));
  return mapped.length ? mapped : list.filter((t) => !t.clients.length);
}

/** Tenant por id; sem id, o primeiro configurado. */
export function tenant(id?: string): DtTenant {
  const list = active();
  if (!list.length) throw new UpstreamError('Dynatrace', 503, 'nenhum tenant configurado (DT_<CLIENTE>_URL/TOKEN no backend/.env)');
  if (!id) return list[0];
  const t = list.find((x) => x.id === id.toLowerCase());
  if (!t) throw new UpstreamError('Dynatrace', 400, `tenant "${id}" não configurado (disponíveis: ${list.map((x) => x.id).join(', ')})`);
  return t;
}

export async function ping(t: DtTenant) {
  if (t.mode === 'platform') {
    const r = await t.dql<{ n: string }>('fetch dt.davis.problems, from:now()-24h | summarize n = countDistinct(event.id)');
    return `${r[0]?.n ?? 0} problem(s) nas últimas 24h (Grail)`;
  }
  const r = await t.client.get<{ totalCount: number }>('/api/v2/problems', { pageSize: 1, from: 'now-24h' });
  return `${r.totalCount} problem(s) nas últimas 24h`;
}

/** Literal de string seguro para DQL. */
export const dqlStr = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

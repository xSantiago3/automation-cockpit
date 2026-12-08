import { config } from '../config.js';
import { createClient, UpstreamError } from './http.js';

const { url, token, user, password, clientId, clientSecret } = config.snow;

/** Modo de autenticação, por prioridade: OAuth client_credentials > token Bearer > usuário/senha. */
export const snowAuthMode = clientId && clientSecret ? 'oauth' : token ? 'bearer' : user ? 'basic' : 'none';

let oauth: { token: string; expiresAt: number } | null = null;
let pending: Promise<string> | null = null;

async function fetchOAuthToken(): Promise<string> {
  const res = await fetch(`${url}/oauth_token.do`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  if (!res.ok) throw new UpstreamError('ServiceNow OAuth', res.status, text.slice(0, 300) || res.statusText);
  const data = JSON.parse(text) as { access_token: string; expires_in?: number };
  // Renova 60s antes de expirar.
  oauth = { token: data.access_token, expiresAt: Date.now() + ((data.expires_in ?? 1800) - 60) * 1000 };
  return data.access_token;
}

async function oauthToken() {
  if (oauth && oauth.expiresAt > Date.now()) return oauth.token;
  pending ??= fetchOAuthToken().finally(() => (pending = null));
  return pending;
}

const staticAuth = token ? `Bearer ${token}` : `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

export const snow = createClient(
  'ServiceNow',
  url,
  snowAuthMode === 'oauth' ? async () => ({ Authorization: `Bearer ${await oauthToken()}` }) : { Authorization: staticAuth },
  60000,
);

export async function ping() {
  const r = await snow.get<{ result: unknown[] }>('/api/now/table/incident', { sysparm_limit: 1, sysparm_fields: 'number' });
  // A Table API devolve 200 com 0 linhas quando a ACL esconde os registros.
  return r.result.length ? `acesso à tabela incident OK (${snowAuthMode})` : `autenticou (${snowAuthMode}), mas incident veio vazio — verificar ACL/roles`;
}

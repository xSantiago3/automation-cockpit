export class UpstreamError extends Error {
  constructor(public service: string, public status: number, message: string) {
    super(`[${service}] ${status} ${message}`);
  }
}

export interface HttpClient {
  configured: boolean;
  get<T = unknown>(path: string, query?: Record<string, string | number | undefined>): Promise<T>;
  getText(path: string, query?: Record<string, string | number | undefined>): Promise<string>;
  post<T = unknown>(path: string, body?: unknown): Promise<T>;
}

type Headers = Record<string, string>;

/** `headers` pode ser fixo ou uma função assíncrona (ex.: token OAuth renovado sob demanda). */
export function createClient(service: string, baseUrl: string, headers: Headers | (() => Promise<Headers>), timeoutMs = 30000): HttpClient {
  const configured = Boolean(baseUrl);

  async function request(method: string, path: string, query?: Record<string, string | number | undefined>, body?: unknown, accept = 'application/json') {
    if (!configured) throw new UpstreamError(service, 503, 'não configurado (verifique o .env)');
    const url = new URL(path.startsWith('http') ? path : baseUrl + path);
    for (const [k, v] of Object.entries(query ?? {})) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
    const res = await fetch(url, {
      method,
      headers: { Accept: accept, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(typeof headers === 'function' ? await headers() : headers) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new UpstreamError(service, res.status, text.slice(0, 500) || res.statusText);
    }
    return res;
  }

  return {
    configured,
    async get(path, query) {
      return (await request('GET', path, query)).json();
    },
    async getText(path, query) {
      return (await request('GET', path, query, undefined, 'text/plain, */*')).text();
    },
    async post(path, body) {
      const res = await request('POST', path, undefined, body ?? {});
      const text = await res.text();
      return text ? JSON.parse(text) : ({} as never);
    },
  };
}

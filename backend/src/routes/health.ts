import { Router } from 'express';
import type { HttpClient } from '../clients/http.js';
import * as awx from '../clients/awx.js';
import * as snow from '../clients/servicenow.js';
import * as dt from '../clients/dynatrace.js';

export const healthRouter = Router();

type Check = { client: HttpClient; ping: () => Promise<string>; missing?: string };

const checks = (): Record<string, Check> => ({
  awx: { client: awx.awx, ping: awx.ping },
  servicenow: { client: snow.snow, ping: snow.ping },
  // Um item por tenant Dynatrace (dynatrace:cliente_a, dynatrace:cliente_b…).
  ...Object.fromEntries(
    dt.tenants.map((t) => [
      `dynatrace:${t.id}`,
      { client: t.client, ping: () => dt.ping(t), missing: !t.url ? `DT_${t.id.toUpperCase()}_URL vazio` : !t.hasToken ? 'DT_TOKEN vazio' : undefined },
    ]),
  ),
  ...(dt.tenants.length ? {} : { dynatrace: { client: { configured: false } as HttpClient, ping: async () => '', missing: 'nenhum DT_<CLIENTE>_URL preenchido' } }),
});

healthRouter.get('/', (_req, res) => {
  res.json({ status: 'ok' });
});

/** Testa conectividade + credencial de cada integração. */
healthRouter.get('/integrations', async (_req, res) => {
  const entries = await Promise.all(
    Object.entries(checks()).map(async ([name, { client, ping, missing }]) => {
      if (!client.configured) return [name, { ok: false, detail: missing ?? 'não configurado' }];
      const started = Date.now();
      try {
        return [name, { ok: true, detail: await ping(), ms: Date.now() - started }];
      } catch (e) {
        return [name, { ok: false, detail: (e as Error).message, ms: Date.now() - started }];
      }
    }),
  );
  res.json(Object.fromEntries(entries));
});

import { config } from './config.js';
import express, { type ErrorRequestHandler } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { UpstreamError } from './clients/http.js';
import { healthRouter } from './routes/health.js';
import { historyRouter } from './routes/history.js';
import { automationsRouter } from './routes/automations.js';
import { availabilityRouter, clientsRouter } from './routes/availability.js';
import { mttrRouter } from './routes/mttr.js';
import { reportsRouter } from './routes/reports.js';
import { agentRouter } from './routes/agent.js';
import { journeyRouter } from './routes/journey.js';
import { proposalRouter } from './routes/proposal.js';
import { robotsRouter } from './routes/robots.js';

const app = express();
const labKey = process.env.LAB_PASSWORD;
if (labKey) {
  // Background polling must not keep the sandbox alive.
  const idle = setTimeout(() => process.exit(0), 30 * 60 * 1000);
  idle.unref();
  const expected = 'Basic ' + Buffer.from('admin:' + labKey).toString('base64');
  const origin = 'http://127.0.0.1:' + config.port;
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Frame-Options', 'DENY');
    if (req.get('host') !== new URL(origin).host || (req.method !== 'GET' && req.get('origin') !== origin)) {
      res.sendStatus(403);
      return;
    }
    if (req.get('authorization') !== expected) {
      res.set('WWW-Authenticate', 'Basic realm="Private AIOps Lab"').sendStatus(401);
      return;
    }
    if (req.method === 'POST' || req.get('sec-fetch-dest') === 'document') idle.refresh();
    next();
  });
}
app.use(express.json());

app.use('/api/health', healthRouter);
app.use('/api/history', historyRouter);
app.use('/api/automations', automationsRouter);
app.use('/api/clients', clientsRouter);
app.use('/api/availability', availabilityRouter);
app.use('/api/mttr', mttrRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/agent', agentRouter);
app.use('/api/journey', journeyRouter);
app.use('/api/proposal', proposalRouter);
app.use('/api/robots', robotsRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Rota não encontrada' });
});

// Em produção o backend também serve o build do frontend (uma imagem só no cluster).
const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
}

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  console.error(err);
  // Erros de upstream (inclusive 401/403 do token do backend) viram 502 para o browser.
  // Erros de validação do upstream (400/404/409) passam adiante; falha de credencial/servidor vira 502.
  const status = err instanceof UpstreamError ? ([400, 404, 409].includes(err.status) ? err.status : 502) : 500;
  res.status(status).json({ error: err?.message ?? 'Erro interno' });
};
app.use(onError);

const listen = () => {
  console.log(`Command Center API em http://localhost:${config.port}`);
};
if (labKey) app.listen(config.port, '127.0.0.1', listen);
else app.listen(config.port, listen);

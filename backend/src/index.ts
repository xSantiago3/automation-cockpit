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

app.listen(config.port, () => {
  console.log(`Automation Cockpit API em http://localhost:${config.port}`);
});

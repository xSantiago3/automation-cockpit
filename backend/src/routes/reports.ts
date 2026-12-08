import { Router } from 'express';
import { automationReport } from '../services/automationReport.js';
import { closures } from '../services/closures.js';
import { dynatraceAutomationReport } from '../services/dtAutomationReport.js';

export const reportsRouter = Router();

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/** Período: `from`/`to` ISO, ou `days` (padrão 30) até agora. */
function range(q: Record<string, unknown>) {
  const to = str(q.to) ?? new Date().toISOString();
  const days = Math.min(366, Math.max(1, Number(q.days) || 30));
  const from = str(q.from) ?? new Date(Date.parse(to) - days * 86_400_000).toISOString();
  return { from, to };
}

reportsRouter.get('/automations', async (req, res) => {
  res.json(await automationReport({ ...range(req.query), template: str(req.query.template), inventory: str(req.query.inventory) }, req.query.refresh === '1'));
});

reportsRouter.get('/automations-dynatrace', async (req, res) => {
  res.json(await dynatraceAutomationReport({ ...range(req.query), sigla: str(req.query.sigla), template: str(req.query.template) }));
});

/** Fechamentos automatizado x manual nos últimos 12 meses (ServiceNow). */
reportsRouter.get('/closures', async (req, res) => {
  const clients = str(req.query.clients)?.split('|').filter(Boolean);
  res.json(await closures(clients, req.query.refresh === '1'));
});

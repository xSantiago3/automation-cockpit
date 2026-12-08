import { Router, type Request } from 'express';
import { incidentList, options, summary, trend, type IncidentSelector, type MttrQuery } from '../services/mttr.js';

export const mttrRouter = Router();

const list = (v: unknown, sep = '|') => (typeof v === 'string' && v ? v.split(sep).map((s) => s.trim()).filter(Boolean) : undefined);
const int = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
};

function parse(req: Request): MttrQuery {
  const now = new Date();
  return {
    year: int(req.query.year, now.getFullYear(), 2015, 2100),
    month: int(req.query.month, now.getMonth() + 1, 1, 12),
    clients: list(req.query.clients),
    groups: list(req.query.groups),
    priorities: list(req.query.priorities, ','),
    includeAlerts: req.query.includeAlerts === '1',
  };
}

mttrRouter.get('/options', async (_req, res) => {
  res.json(await options());
});

mttrRouter.get('/summary', async (req, res) => {
  res.json(await summary(parse(req), req.query.refresh === '1'));
});

mttrRouter.get('/trend', async (req, res) => {
  const months = int(req.query.months, 6, 1, 24);
  const granularity = req.query.granularity === 'month' ? 'month' : 'fortnight';
  res.json(await trend({ ...parse(req), months, granularity }));
});

mttrRouter.get('/incidents', async (req, res) => {
  const kind = String(req.query.kind ?? 'all');
  const value = String(req.query.value ?? '');
  const sel: IncidentSelector =
    kind === 'category' || kind === 'offender' ? { kind, value } : { kind: (['resolved', 'automated', 'fcr'].includes(kind) ? kind : 'all') as 'all' };
  res.json(await incidentList(parse(req), req.query.period === 'previous' ? 'previous' : 'current', sel));
});

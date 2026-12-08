import { Router } from 'express';
import { annual, dayIncidents, monthly } from '../services/availability.js';
import { listClients } from '../services/snowClients.js';

export const availabilityRouter = Router();
export const clientsRouter = Router();

/** `clients=A|B|C` (pipe, porque nomes podem ter vírgula). Vazio = todos. */
const parseClients = (v: unknown) => (typeof v === 'string' && v ? v.split('|').map((s) => s.trim()).filter(Boolean) : undefined);

const now = new Date();
const int = (v: unknown, def: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
};

clientsRouter.get('/', async (_req, res) => {
  res.json(await listClients());
});

availabilityRouter.get('/monthly', async (req, res) => {
  const year = int(req.query.year, now.getFullYear(), 2015, 2100);
  const month = int(req.query.month, now.getMonth() + 1, 1, 12);
  res.json(await monthly(year, month, parseClients(req.query.clients), req.query.refresh === '1'));
});

availabilityRouter.get('/annual', async (req, res) => {
  const year = int(req.query.year, now.getFullYear(), 2015, 2100);
  res.json(await annual(year, parseClients(req.query.clients), req.query.refresh === '1'));
});

availabilityRouter.get('/day', async (req, res) => {
  const year = int(req.query.year, now.getFullYear(), 2015, 2100);
  const month = int(req.query.month, 1, 1, 12);
  const day = int(req.query.day, 1, 1, 31);
  const client = typeof req.query.client === 'string' ? req.query.client : '';
  if (!client) return void res.status(400).json({ error: 'client é obrigatório' });
  res.json(await dayIncidents(year, month, day, client));
});

import { Router } from 'express';
import { automationShowcase, incidentJourney, searchIncidents } from '../services/journey.js';

export const journeyRouter = Router();

const list = (v: unknown) => (typeof v === 'string' && v ? v.split('|').map((s) => s.trim()).filter(Boolean) : undefined);

journeyRouter.get('/showcase', async (req, res) => {
  const d = Number(req.query.days);
  const days = [7, 30, 90].includes(d) ? d : 30;
  res.json(await automationShowcase({ days, clients: list(req.query.clients) }, req.query.refresh === '1'));
});

journeyRouter.get('/incident/:number', async (req, res) => {
  res.json(await incidentJourney(req.params.number, req.query.refresh === '1'));
});

journeyRouter.get('/search', async (req, res) => {
  res.json(await searchIncidents(String(req.query.q ?? '')));
});

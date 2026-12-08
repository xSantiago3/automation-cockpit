import { Router } from 'express';
import { jobDetail, jobStdout, listHistory, listOptions, type AutomationType } from '../services/history.js';

export const historyRouter = Router();

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

historyRouter.get('/', async (req, res) => {
  res.json(
    await listHistory({
      from: str(req.query.from),
      to: str(req.query.to),
      types: str(req.query.types)?.split(',') as AutomationType[] | undefined,
      healthcheck: str(req.query.healthcheck),
      remediation: str(req.query.remediation),
      area: str(req.query.area),
      page: Math.max(1, Number(req.query.page) || 1),
      pageSize: Math.min(100, Math.max(1, Number(req.query.pageSize) || 10)),
    }),
  );
});

historyRouter.get('/options', async (_req, res) => {
  res.json(await listOptions());
});

historyRouter.get('/:id', async (req, res) => {
  const d = await jobDetail(Number(req.params.id));
  if (!d) return void res.status(404).json({ error: 'Job não encontrado' });
  res.json(d);
});

historyRouter.get('/:id/stdout', async (req, res) => {
  res.type('text/plain').send(await jobStdout(Number(req.params.id)));
});

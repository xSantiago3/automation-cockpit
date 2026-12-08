import { Router } from 'express';
import { config } from '../config.js';
import { jobStatus, launch, launchDetails, listTemplates, runningCount, type TemplateKind } from '../services/automations.js';

export const automationsRouter = Router();

const kindOf = (v: string): TemplateKind => (v === 'workflow' ? 'workflow' : 'job');

/** Lista templates. `scope=healthcheck` só health checks; `scope=tasks` (padrão) o resto. */
automationsRouter.get('/', async (req, res) => {
  const scope = req.query.scope === 'healthcheck' ? 'healthcheck' : req.query.scope === 'all' ? 'all' : 'tasks';
  const all = await listTemplates();
  const items = scope === 'all' ? all : all.filter((t) => t.isHealthCheck === (scope === 'healthcheck'));
  res.json({
    items,
    organizations: [...new Set(items.map((t) => t.organization).filter(Boolean))].sort(),
    projects: [...new Set(items.map((t) => t.project).filter(Boolean))].sort(),
  });
});

automationsRouter.get('/running', async (_req, res) => {
  res.json({ count: await runningCount() });
});

automationsRouter.get('/jobs/:id', async (req, res) => {
  const s = await jobStatus(Number(req.params.id));
  if (!s) return void res.status(404).json({ error: 'Job não encontrado' });
  res.json(s);
});

automationsRouter.get('/:kind/:id/launch', async (req, res) => {
  res.json(await launchDetails(kindOf(req.params.kind), Number(req.params.id)));
});

automationsRouter.post('/:kind/:id/launch', async (req, res) => {
  if (!config.launchEnabled) return void res.status(403).json({ error: 'Execução desabilitada neste ambiente (AWX_LAUNCH_ENABLED=0).' });
  const { limit, extra_vars } = req.body ?? {};
  const result = await launch(kindOf(req.params.kind), Number(req.params.id), {
    limit: typeof limit === 'string' ? limit : undefined,
    extra_vars: extra_vars && typeof extra_vars === 'object' ? extra_vars : undefined,
  });
  console.log(`[launch] ${req.params.kind}/${req.params.id} -> job ${result.jobId} (limit=${limit ?? '-'})`);
  res.status(201).json(result);
});

import { Router } from 'express';
import { EXAMPLES, ask, resetThread } from '../services/agent/agent.js';
import { llmConfigured } from '../services/agent/llm.js';
import { siglaDashboard, siglaRanking } from '../services/sigla.js';

export const agentRouter = Router();

agentRouter.get('/info', (_req, res) => {
  res.json({ llmConfigured: llmConfigured(), examples: EXAMPLES, rcaEnabled: false });
});

agentRouter.post('/chat', async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message) return void res.status(400).json({ error: 'message é obrigatório' });
  res.json(await ask(message.slice(0, 4000), typeof req.body?.threadId === 'string' ? req.body.threadId : undefined));
});

agentRouter.delete('/chat/:threadId', (req, res) => {
  resetThread(req.params.threadId);
  res.status(204).end();
});

agentRouter.get('/sigla', async (req, res) => {
  const client = typeof req.query.client === 'string' ? req.query.client : '';
  if (!client) return void res.status(400).json({ error: 'client é obrigatório' });
  res.json(await siglaDashboard(client));
});

agentRouter.get('/sigla-ranking', async (req, res) => {
  res.json(await siglaRanking(req.query.refresh === '1'));
});

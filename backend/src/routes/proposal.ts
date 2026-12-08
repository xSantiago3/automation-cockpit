import { Router } from 'express';
import { proposalStatus } from '../services/proposal.js';

export const proposalRouter = Router();

proposalRouter.get('/:numero', async (req, res) => {
  const client = typeof req.query.client === 'string' && req.query.client ? req.query.client : undefined;
  res.json(await proposalStatus(req.params.numero, client, req.query.refresh === '1'));
});

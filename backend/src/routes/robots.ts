import { Router } from 'express';
import { robotsHealth } from '../services/robotHealth.js';

export const robotsRouter = Router();

/** Robôs parados (alerta global do cockpit). */
robotsRouter.get('/health', async (req, res) => {
  res.json(await robotsHealth(req.query.refresh === '1'));
});

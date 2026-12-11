import { Router } from 'express';
import type { DB } from '../../db/connection.js';

export function healthRouter(db: DB): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    let database: 'ok' | 'error' = 'ok';
    try {
      db.prepare('SELECT 1').get();
    } catch {
      database = 'error';
    }

    const healthy = database === 'ok';
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'error',
      database,
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}

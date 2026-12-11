import express, { type Express } from 'express';
import type { DB } from './db/connection.js';
import { healthRouter } from './modules/health/health.routes.js';

export interface AppDeps {
  db: DB;
}

export function createApp({ db }: AppDeps): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json());

  app.use('/health', healthRouter(db));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not Found' });
  });

  return app;
}

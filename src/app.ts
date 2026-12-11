import express, { type Express } from 'express';
import type { DB } from './db/connection.js';
import { healthRouter } from './modules/health/health.routes.js';
import { errorHandler } from './shared/middleware/error-handler.js';
import { notFoundHandler } from './shared/middleware/not-found.js';

export interface AppDeps {
  db: DB;
  nodeEnv?: string;
}

export function createApp({ db, nodeEnv = process.env['NODE_ENV'] ?? 'development' }: AppDeps): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json());

  app.use('/health', healthRouter(db));

  // Must stay last: unmatched routes, then errors.
  app.use(notFoundHandler);
  app.use(errorHandler({ exposeErrors: nodeEnv !== 'production' }));

  return app;
}

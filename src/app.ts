import express, { type Express } from 'express';
import { config, type Environment } from './config.js';
import type { DB } from './db/connection.js';
import { healthRouter } from './modules/health/health.routes.js';
import { errorHandler } from './shared/middleware/error-handler.js';
import { notFoundHandler } from './shared/middleware/not-found.js';

export interface AppDeps {
  db: DB;
  env?: Environment;
}

export function createApp({ db, env = config.env }: AppDeps): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json());

  app.use('/health', healthRouter(db));

  // Must stay last: unmatched routes, then errors.
  app.use(notFoundHandler);
  app.use(errorHandler({ exposeErrors: env !== 'production' }));

  return app;
}

import express, { type Express } from 'express';
import { config, type Environment } from './config.js';
import type { DB } from './db/connection.js';
import { deriveClickHashSecret } from './modules/analytics/click-info.js';
import { clicksRepository } from './modules/analytics/clicks.repository.js';
import { clicksService } from './modules/analytics/clicks.service.js';
import { authRepository } from './modules/auth/auth.repository.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { authService } from './modules/auth/auth.service.js';
import { createDashboardModule } from './modules/dashboard/dashboard.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { createUrlsModule } from './modules/urls/urls.routes.js';
import { errorHandler } from './shared/middleware/error-handler.js';
import { notFoundHandler } from './shared/middleware/not-found.js';
import { requestLogger, type LogFn } from './shared/middleware/request-logger.js';

export interface AppDeps {
  db: DB;
  env?: Environment;
  jwtSecret?: string;
  /** Request log sink. Defaults to console.log, or no logging when env is "test". */
  logRequest?: LogFn | false;
  /** Public base for short links. Defaults to config.baseUrl (PUBLIC_BASE_URL). */
  baseUrl?: string | undefined;
  /** Key for hashing visitor IPs. Defaults to CLICK_HASH_SECRET, else derived from jwtSecret. */
  clickHashSecret?: string;
  /** Clock for the dashboard's time windows and URL expiration. Injectable for tests. */
  now?: () => Date;
}

export function createApp({
  db,
  env = config.env,
  jwtSecret = config.jwtSecret,
  logRequest,
  baseUrl = config.baseUrl,
  clickHashSecret = config.clickHashSecret ?? deriveClickHashSecret(jwtSecret),
  now,
}: AppDeps): Express {
  const app = express();

  app.disable('x-powered-by');

  // Must stay first so every request is logged, including 404s and errors.
  const log = logRequest ?? (env === 'test' ? false : console.log);
  if (log) app.use(requestLogger(log));

  app.use(express.json());

  app.use('/health', healthRouter(db));

  const auth = authService(authRepository(db), jwtSecret);
  app.use('/auth', authRouter(auth));

  app.use('/dashboard', createDashboardModule(db, jwtSecret, baseUrl, now));

  const clicks = clicksService(clicksRepository(db), clickHashSecret);
  const urls = createUrlsModule(db, jwtSecret, baseUrl, clicks, now);
  app.use('/urls', urls.api);
  // Catch-all GET /:code: must come after every other route.
  app.use(urls.redirect);

  // Must stay last: unmatched routes, then errors.
  app.use(notFoundHandler);
  app.use(errorHandler({ exposeErrors: env !== 'production' }));

  return app;
}

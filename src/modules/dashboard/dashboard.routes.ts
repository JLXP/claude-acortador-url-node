import { Router } from 'express';
import type { DB } from '../../db/connection.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { buildShortUrl } from '../urls/short-url.js';
import { dashboardRepository } from './dashboard.repository.js';
import { dashboardService, type DashboardService } from './dashboard.service.js';

/** GET /dashboard?range=7d|30d|90d&limit=&offset= — overview of the caller's URLs. */
export function dashboardRouter(
  service: DashboardService,
  jwtSecret: string,
  baseUrl?: string,
): Router {
  const router = Router();

  router.get('/', requireAuth(jwtSecret), (req, res, next) => {
    const userId = req.user?.id;
    if (userId === undefined) {
      next(new Error('Authentication middleware did not attach a user'));
      return;
    }
    const dashboard = service.get(userId, {
      range: req.query['range'],
      limit: req.query['limit'],
      offset: req.query['offset'],
    });
    res.json({
      ...dashboard,
      urls: dashboard.urls.map((url) => ({
        ...url,
        shortUrl: buildShortUrl(req, url.code, baseUrl),
      })),
    });
  });

  return router;
}

export function createDashboardModule(
  db: DB,
  jwtSecret: string,
  baseUrl?: string,
  now?: () => Date,
): Router {
  return dashboardRouter(dashboardService(dashboardRepository(db), now), jwtSecret, baseUrl);
}

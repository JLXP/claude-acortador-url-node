import { Router, type Request } from 'express';
import type { DB } from '../../db/connection.js';
import type { ClicksService } from '../analytics/clicks.service.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { buildShortUrl } from './short-url.js';
import type { ShortUrl } from './urls.repository.js';
import { urlsRepository } from './urls.repository.js';
import { urlsService, type UrlsService } from './urls.service.js';

function present(req: Request, url: ShortUrl, baseUrl: string | undefined) {
  return { ...url, shortUrl: buildShortUrl(req, url.code, baseUrl) };
}

/** API: POST /urls (create) and GET /urls (list). */
export function urlsRouter(
  service: UrlsService,
  jwtSecret: string,
  baseUrl?: string,
): Router {
  const router = Router();

  router.post('/', requireAuth(jwtSecret), (req, res, next) => {
    const userId = req.user?.id;
    if (userId === undefined) {
      next(new Error('Authentication middleware did not attach a user'));
      return;
    }
    const body: unknown = req.body;
    const { url, alias, expiresAt } =
      typeof body === 'object' && body !== null
        ? (body as { url?: unknown; alias?: unknown; expiresAt?: unknown })
        : {};
    const created = service.shorten(url, userId, { alias, expiresAt });
    res.status(201).location(`/${created.code}`).json(present(req, created, baseUrl));
  });

  router.get('/', (req, res) => {
    res.json({ urls: service.list().map((u) => present(req, u, baseUrl)) });
  });

  router.delete('/:code', requireAuth(jwtSecret), (req, res, next) => {
    const userId = req.user?.id;
    if (userId === undefined) {
      next(new Error('Authentication middleware did not attach a user'));
      return;
    }
    service.delete(req.params.code, userId);
    res.status(204).end();
  });

  return router;
}

/**
 * GET /:code → 302 to the original URL.
 * 302 rather than 301 so browsers don't cache it and every visit reaches
 * the server, where it is recorded as a click. Paths that aren't a valid
 * code, or unknown codes, fall through to the 404 handler. Expired URLs
 * answer 410 and are not recorded as clicks.
 */
export function redirectRouter(
  service: UrlsService,
  clicks?: ClicksService,
  logError: (err: unknown) => void = (err) => console.error(err),
): Router {
  const router = Router();

  router.get('/:code', (req, res, next) => {
    const found = service.resolve(req.params.code);
    if (!found) {
      next();
      return;
    }
    // Express also routes HEAD here; only real GET visits count as clicks.
    if (clicks && req.method === 'GET') {
      try {
        clicks.record(found.code, {
          ip: req.ip,
          referer: req.get('referer'),
          userAgent: req.get('user-agent'),
        });
      } catch (err) {
        // Analytics must never break the redirect itself.
        logError(err);
      }
    }
    res.redirect(302, found.originalUrl);
  });

  return router;
}

/** Wires repository → service for both routers. */
export function createUrlsModule(
  db: DB,
  jwtSecret: string,
  baseUrl?: string,
  clicks?: ClicksService,
  now?: () => Date,
): { api: Router; redirect: Router } {
  const service = urlsService(urlsRepository(db), undefined, now);
  return { api: urlsRouter(service, jwtSecret, baseUrl), redirect: redirectRouter(service, clicks) };
}

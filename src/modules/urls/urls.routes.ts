import { Router, type Request } from 'express';
import type { DB } from '../../db/connection.js';
import { requireAuth } from '../auth/auth.middleware.js';
import type { ShortUrl } from './urls.repository.js';
import { urlsRepository } from './urls.repository.js';
import { urlsService, type UrlsService } from './urls.service.js';

/** baseUrl comes from config (PUBLIC_BASE_URL); without it, fall back to the request's origin. */
function present(req: Request, url: ShortUrl, baseUrl: string | undefined) {
  const origin = baseUrl ?? `${req.protocol}://${req.get('host')}`;
  return { ...url, shortUrl: `${origin}/${url.code}` };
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
    const url = typeof body === 'object' && body !== null ? (body as { url?: unknown }).url : undefined;
    const created = service.shorten(url, userId);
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
 * the server (needed for the analytics module later). Paths that aren't a
 * valid code, or unknown codes, fall through to the 404 handler.
 */
export function redirectRouter(service: UrlsService): Router {
  const router = Router();

  router.get('/:code', (req, res, next) => {
    const found = service.resolve(req.params.code);
    if (!found) {
      next();
      return;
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
): { api: Router; redirect: Router } {
  const service = urlsService(urlsRepository(db));
  return { api: urlsRouter(service, jwtSecret, baseUrl), redirect: redirectRouter(service) };
}

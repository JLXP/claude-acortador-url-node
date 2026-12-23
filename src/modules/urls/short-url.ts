import type { Request } from 'express';

/** baseUrl comes from config (PUBLIC_BASE_URL); without it, fall back to the request's origin. */
export function buildShortUrl(req: Request, code: string, baseUrl: string | undefined): string {
  const origin = baseUrl ?? `${req.protocol}://${req.get('host')}`;
  return `${origin}/${code}`;
}

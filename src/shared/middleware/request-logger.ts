import type { RequestHandler } from 'express';

export type LogFn = (line: string) => void;

/**
 * Logs one line per request once the response is done:
 *   GET /health → 200 (12ms)
 *
 * Only method, path, status and duration are logged. The body and the
 * query string are left out on purpose: they can carry passwords or tokens.
 */
export function requestLogger(log: LogFn = console.log): RequestHandler {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    // Capture now: routers rewrite req.url while the request is handled.
    const path = req.originalUrl.split('?')[0] ?? req.originalUrl;
    let logged = false;

    const done = (): void => {
      if (logged) return;
      logged = true;
      const ms = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
      // Client hung up before the response was sent.
      const status = res.writableFinished ? String(res.statusCode) : 'aborted';
      log(`${req.method} ${path} → ${status} (${ms}ms)`);
    };

    res.on('finish', done);
    res.on('close', done);
    next();
  };
}

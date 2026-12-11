import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase, type DB } from '../src/db/connection.js';
import { errorHandler } from '../src/shared/middleware/error-handler.js';
import { notFoundHandler } from '../src/shared/middleware/not-found.js';
import { startServer, type RunningServer } from './helpers/server.js';

describe('404 handler (real app)', () => {
  let db: DB;
  let srv: RunningServer;

  beforeAll(async () => {
    db = openDatabase(':memory:');
    srv = await startServer(createApp({ db, nodeEnv: 'test' }));
  });

  afterAll(async () => {
    await srv.close();
    db.close();
  });

  it('returns 404 JSON for an unknown route', async () => {
    const res = await fetch(`${srv.baseUrl}/does-not-exist`);

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toMatch(/application\/json/);
    expect(await res.json()).toEqual({
      error: 'Not Found',
      message: 'Route GET /does-not-exist does not exist',
    });
  });

  it('returns 404 for an unsupported method on an existing path', async () => {
    const res = await fetch(`${srv.baseUrl}/health`, { method: 'DELETE' });
    expect(res.status).toBe(404);
  });

  it('returns 400 (not 500) for malformed JSON bodies', async () => {
    const res = await fetch(`${srv.baseUrl}/health`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{bad json',
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'Bad Request' });
  });
});

/**
 * Builds an app with routes that blow up, followed by the same
 * terminal middlewares createApp uses.
 */
function buildFailingApp(nodeEnv: string) {
  const app = express();
  app.get('/ok', (_req, res) => {
    res.json({ ok: true });
  });
  app.get('/boom-sync', () => {
    throw new Error('secret db password leaked');
  });
  app.get('/boom-async', async () => {
    await Promise.resolve();
    throw new Error('async secret');
  });
  app.get('/boom-non-error', () => {
    throw 'a plain string';
  });
  app.use(notFoundHandler);
  app.use(errorHandler({ exposeErrors: nodeEnv !== 'production', log: () => {} }));
  return app;
}

describe('global error handler', () => {
  describe('in development', () => {
    let srv: RunningServer;
    beforeAll(async () => {
      srv = await startServer(buildFailingApp('development'));
    });
    afterAll(() => srv.close());

    it('returns 500 with the error message for sync throws', async () => {
      const res = await fetch(`${srv.baseUrl}/boom-sync`);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: 'Internal Server Error',
        message: 'secret db password leaked',
      });
    });

    it('catches rejected promises from async handlers', async () => {
      const res = await fetch(`${srv.baseUrl}/boom-async`);
      expect(res.status).toBe(500);
      expect(await res.json()).toMatchObject({ message: 'async secret' });
    });

    it('handles thrown non-Error values', async () => {
      const res = await fetch(`${srv.baseUrl}/boom-non-error`);
      expect(res.status).toBe(500);
      expect(await res.json()).toMatchObject({ message: 'a plain string' });
    });

    it('keeps serving requests after errors (server does not crash)', async () => {
      for (const path of ['/boom-sync', '/boom-async', '/boom-non-error']) {
        expect((await fetch(`${srv.baseUrl}${path}`)).status).toBe(500);
      }
      const res = await fetch(`${srv.baseUrl}/ok`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    });
  });

  describe('in production', () => {
    let srv: RunningServer;
    beforeAll(async () => {
      srv = await startServer(buildFailingApp('production'));
    });
    afterAll(() => srv.close());

    it('returns a generic 500 without internal details', async () => {
      for (const path of ['/boom-sync', '/boom-async', '/boom-non-error']) {
        const res = await fetch(`${srv.baseUrl}${path}`);
        expect(res.status).toBe(500);
        const raw = await res.text();
        expect(JSON.parse(raw)).toEqual({ error: 'Internal Server Error' });
        expect(raw).not.toMatch(/secret|plain string|stack/i);
      }
    });
  });

  it('logs unexpected errors', async () => {
    const log = vi.fn();
    const app = express();
    app.get('/boom', () => {
      throw new Error('logged');
    });
    app.use(errorHandler({ exposeErrors: false, log }));
    const srv = await startServer(app);
    try {
      await fetch(`${srv.baseUrl}/boom`);
      expect(log).toHaveBeenCalledOnce();
      expect(log.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    } finally {
      await srv.close();
    }
  });
});

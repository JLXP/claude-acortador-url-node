import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase, type DB } from '../src/db/connection.js';
import { startServer, type RunningServer } from './helpers/server.js';

const START = new Date('2026-12-22T15:00:00.000Z');
const EXPIRES_AT = '2026-12-22T16:00:00.000Z';

describe('URL expiration', () => {
  let db: DB;
  let srv: RunningServer;
  let token: string;
  let now = START;

  beforeAll(async () => {
    db = openDatabase(':memory:');
    srv = await startServer(
      createApp({ db, env: 'test', jwtSecret: 'expiration-test-secret', now: () => now }),
    );
    const res = await fetch(`${srv.baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'exp@example.com', password: 'secure-password', name: 'Exp' }),
    });
    token = ((await res.json()) as { token: string }).token;
  });

  afterAll(async () => {
    await srv.close();
    db.close();
  });

  beforeEach(() => {
    now = START;
    db.exec('DELETE FROM urls');
  });

  function shorten(body: Record<string, unknown>): Promise<Response> {
    return fetch(`${srv.baseUrl}/urls`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ url: 'https://example.com/', ...body }),
    });
  }

  function visit(method = 'GET'): Promise<Response> {
    return fetch(`${srv.baseUrl}/promo`, { method, redirect: 'manual' });
  }

  async function dashboardUrls(): Promise<unknown[]> {
    const res = await fetch(`${srv.baseUrl}/dashboard`, {
      headers: { authorization: `Bearer ${token}` },
    });
    return ((await res.json()) as { urls: unknown[] }).urls;
  }

  it('never expires by default', async () => {
    const res = await shorten({ alias: 'promo' });
    expect(await res.json()).toMatchObject({ expiresAt: null });
    now = new Date('2099-01-01T00:00:00.000Z');
    expect((await visit()).status).toBe(302);
    expect(await dashboardUrls()).toMatchObject([{ expiresAt: null, expired: false }]);
  });

  it('normalises the expiration to UTC', async () => {
    const res = await shorten({ expiresAt: '2026-12-22T10:00-06:00' });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ expiresAt: EXPIRES_AT });
  });

  it('redirects until the exact expiration, then answers 410 without recording clicks', async () => {
    await shorten({ alias: 'promo', expiresAt: EXPIRES_AT });

    now = new Date(Date.parse(EXPIRES_AT) - 1);
    expect((await visit()).status).toBe(302);
    expect(await dashboardUrls()).toMatchObject([{ expired: false }]);

    now = new Date(EXPIRES_AT);
    const res = await visit();
    expect(res.status).toBe(410);
    expect(res.headers.get('location')).toBeNull();
    expect(await res.json()).toEqual({ error: 'Gone', message: 'This short URL has expired' });
    expect((await visit('HEAD')).status).toBe(410);
    expect(db.prepare('SELECT COUNT(*) AS n FROM clicks').get()).toEqual({ n: 1 });
  });

  it('keeps an expired URL in the dashboard, with its alias taken until deleted', async () => {
    await shorten({ alias: 'promo', expiresAt: EXPIRES_AT });
    now = new Date('2026-12-23T00:00:00.000Z');

    expect(await dashboardUrls()).toMatchObject([
      { code: 'promo', expiresAt: EXPIRES_AT, expired: true },
    ]);
    expect((await shorten({ alias: 'promo' })).status).toBe(409);

    const removed = await fetch(`${srv.baseUrl}/urls/promo`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(removed.status).toBe(204);
    expect((await shorten({ alias: 'promo' })).status).toBe(201);
  });

  it.each([
    ['in the past', '2026-12-22T14:59:59Z'],
    ['right now', START.toISOString()],
    ['without a time zone', '2027-01-01T10:00:00'],
    ['a date only', '2027-01-01'],
    ['an impossible day', '2027-02-30T10:00:00Z'],
    ['an impossible month', '2027-13-01T10:00:00Z'],
    ['free text', 'tomorrow'],
    ['empty', ''],
    ['null', null],
    ['a number', 1893456000000],
  ])('rejects an expiration %s with 400', async (_label, expiresAt) => {
    const res = await shorten({ expiresAt });
    expect(res.status).toBe(400);
    expect(db.prepare('SELECT COUNT(*) AS n FROM urls').get()).toEqual({ n: 0 });
  });
});

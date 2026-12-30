import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase, type DB } from '../src/db/connection.js';
import { CODE_PATTERN } from '../src/modules/urls/urls.service.js';
import { startServer, type RunningServer } from './helpers/server.js';

interface ShortUrlBody {
  code: string;
  originalUrl: string;
  shortUrl: string;
  createdAt: string;
}

const JWT_SECRET = 'urls-integration-test-secret';

describe('URLs module', () => {
  let db: DB;
  let srv: RunningServer;
  let ownerToken: string;
  let otherToken: string;
  let ownerId: number;

  beforeAll(async () => {
    db = openDatabase(':memory:');
    srv = await startServer(createApp({ db, env: 'test', jwtSecret: JWT_SECRET }));
    const owner = await registerAccount('owner@example.com');
    const other = await registerAccount('other@example.com');
    ownerToken = owner.token;
    ownerId = owner.user.id;
    otherToken = other.token;
  });

  afterAll(async () => {
    await srv.close();
    db.close();
  });

  beforeEach(() => {
    db.exec('DELETE FROM urls');
  });

  async function registerAccount(email: string): Promise<{ token: string; user: { id: number } }> {
    const response = await fetch(`${srv.baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: 'secure-password', name: 'URL test user' }),
    });
    expect(response.status).toBe(201);
    return (await response.json()) as { token: string; user: { id: number } };
  }

  function shorten(body: unknown, token = ownerToken): Promise<Response> {
    return fetch(`${srv.baseUrl}/urls`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
  }

  function remove(code: string, token = ownerToken): Promise<Response> {
    return fetch(`${srv.baseUrl}/urls/${code}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
    });
  }

  describe('POST /urls', () => {
    it('creates a short code for a long URL', async () => {
      const longUrl = 'https://example.com/some/very/long/path?with=query&and=params#hash';
      const res = await shorten({ url: longUrl });

      expect(res.status).toBe(201);
      const body = (await res.json()) as ShortUrlBody;
      expect(body.code).toMatch(CODE_PATTERN);
      expect(body.originalUrl).toBe(longUrl);
      expect(body.shortUrl).toBe(`${srv.baseUrl}/${body.code}`);
      expect(new Date(body.createdAt).toISOString()).toBe(body.createdAt);
      expect(res.headers.get('location')).toBe(`/${body.code}`);
    });

    it('stores the mapping in SQLite', async () => {
      const res = await shorten({ url: 'https://example.com/stored' });
      const { code } = (await res.json()) as ShortUrlBody;

      const row = db.prepare('SELECT code, original_url, user_id FROM urls WHERE code = ?').get(code);
      expect(row).toEqual({
        code,
        original_url: 'https://example.com/stored',
        user_id: ownerId,
      });
    });

    it('generates a different code each time, even for the same URL', async () => {
      const codes = new Set<string>();
      for (let i = 0; i < 20; i++) {
        const res = await shorten({ url: 'https://example.com/same' });
        codes.add(((await res.json()) as ShortUrlBody).code);
      }
      expect(codes.size).toBe(20);
    });

    it('trims surrounding whitespace', async () => {
      const res = await shorten({ url: '  https://example.com/x  ' });
      expect(res.status).toBe(201);
      expect(((await res.json()) as ShortUrlBody).originalUrl).toBe('https://example.com/x');
    });

    it.each([
      ['missing url', {}],
      ['null url', { url: null }],
      ['non-string url', { url: 42 }],
      ['empty url', { url: '   ' }],
      ['relative url', { url: '/just/a/path' }],
      ['not a url', { url: 'not a url' }],
      ['javascript: scheme', { url: 'javascript:alert(1)' }],
      ['ftp: scheme', { url: 'ftp://example.com/file' }],
      ['too long', { url: `https://example.com/${'a'.repeat(2048)}` }],
    ])('rejects %s with 400', async (_label, body) => {
      const res = await shorten(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'Bad Request', message: expect.any(String) });
      expect(db.prepare('SELECT COUNT(*) AS n FROM urls').get()).toEqual({ n: 0 });
    });

    it('uses a custom alias, which redirects and can be deleted', async () => {
      const res = await shorten({ url: 'https://example.com/sale', alias: 'summer_sale-26' });
      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({
        code: 'summer_sale-26',
        shortUrl: `${srv.baseUrl}/summer_sale-26`,
      });

      const visit = await fetch(`${srv.baseUrl}/summer_sale-26`, { redirect: 'manual' });
      expect(visit.status).toBe(302);
      expect(visit.headers.get('location')).toBe('https://example.com/sale');
      expect((await remove('summer_sale-26')).status).toBe(204);
    });

    it.each([
      ['empty', ''],
      ['too short', 'ab'],
      ['too long', 'a'.repeat(33)],
      ['with a slash', 'a/bc'],
      ['with spaces', 'my link'],
      ['with accents', 'otoño'],
      ['null', null],
      ['not a string', 1234],
    ])('rejects an alias that is %s with 400', async (_label, alias) => {
      const res = await shorten({ url: 'https://example.com', alias });
      expect(res.status).toBe(400);
      expect(db.prepare('SELECT COUNT(*) AS n FROM urls').get()).toEqual({ n: 0 });
    });

    it('rejects a taken alias with 409 and keeps the original', async () => {
      await shorten({ url: 'https://example.com/first', alias: 'promo' });
      const res = await shorten({ url: 'https://example.com/second', alias: 'promo' }, otherToken);

      expect(res.status).toBe(409);
      expect(db.prepare('SELECT original_url FROM urls').all()).toEqual([
        { original_url: 'https://example.com/first' },
      ]);
    });

    it.each(['app', 'auth', 'dashboard', 'health', 'urls', 'Dashboard'])(
      'rejects the reserved alias "%s" with 409',
      async (alias) => {
        expect((await shorten({ url: 'https://example.com', alias })).status).toBe(409);
      },
    );

    it('rejects a request without a JSON body with 400', async () => {
      const res = await fetch(`${srv.baseUrl}/urls`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      expect(res.status).toBe(400);
    });

    it('rejects an unauthenticated request with 401', async () => {
      const res = await fetch(`${srv.baseUrl}/urls`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/' }),
      });
      expect(res.status).toBe(401);
    });
  });

  describe('DELETE /urls/:code', () => {
    it('allows the owner to delete their URL', async () => {
      const created = await shorten({ url: 'https://example.com/delete-me' });
      const { code } = (await created.json()) as ShortUrlBody;

      const response = await remove(code);

      expect(response.status).toBe(204);
      expect(db.prepare('SELECT code FROM urls WHERE code = ?').get(code)).toBeUndefined();
    });

    it('returns 403 when a different user tries to delete the URL', async () => {
      const created = await shorten({ url: 'https://example.com/not-yours' }, otherToken);
      const { code } = (await created.json()) as ShortUrlBody;

      const response = await remove(code);

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: 'Forbidden' });
      expect(db.prepare('SELECT code FROM urls WHERE code = ?').get(code)).toEqual({ code });
    });

    it('returns 401 when deletion is unauthenticated', async () => {
      const created = await shorten({ url: 'https://example.com/auth-required' });
      const { code } = (await created.json()) as ShortUrlBody;
      const response = await fetch(`${srv.baseUrl}/urls/${code}`, { method: 'DELETE' });

      expect(response.status).toBe(401);
    });

    it('returns 404 when the URL does not exist', async () => {
      expect((await remove('zzzzzzz')).status).toBe(404);
    });
  });

  describe('GET /:code (redirect)', () => {
    it('redirects with 302 to the original URL', async () => {
      const target = 'https://example.com/destination?a=1';
      const { code } = (await (await shorten({ url: target })).json()) as ShortUrlBody;

      const res = await fetch(`${srv.baseUrl}/${code}`, { redirect: 'manual' });
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe(target);
    });

    it('returns 404 for an unknown code', async () => {
      const res = await fetch(`${srv.baseUrl}/zzzzzzz`, { redirect: 'manual' });
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: 'Not Found' });
    });

    it('returns 404 for paths that are not a valid code', async () => {
      for (const path of ['/abc', '/abcdefgh', '/abc-def', '/abc%20de']) {
        const res = await fetch(`${srv.baseUrl}${path}`, { redirect: 'manual' });
        expect(res.status, path).toBe(404);
      }
    });

    it('is case-sensitive', async () => {
      db.prepare('INSERT INTO urls (code, original_url) VALUES (?, ?)').run('AbCdEfG', 'https://example.com/');
      expect((await fetch(`${srv.baseUrl}/AbCdEfG`, { redirect: 'manual' })).status).toBe(302);
      expect((await fetch(`${srv.baseUrl}/abcdefg`, { redirect: 'manual' })).status).toBe(404);
    });

    it('does not shadow existing routes', async () => {
      expect((await fetch(`${srv.baseUrl}/health`)).status).toBe(200);
    });
  });

  describe('GET /urls', () => {
    it('returns an empty list when nothing was created', async () => {
      const res = await fetch(`${srv.baseUrl}/urls`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ urls: [] });
    });

    it('lists every created URL, newest first', async () => {
      const created: ShortUrlBody[] = [];
      for (const url of ['https://a.example/', 'https://b.example/', 'https://c.example/']) {
        created.push((await (await shorten({ url })).json()) as ShortUrlBody);
      }

      const res = await fetch(`${srv.baseUrl}/urls`);
      const { urls } = (await res.json()) as { urls: ShortUrlBody[] };

      expect(urls).toEqual(created.reverse());
    });
  });
});

describe('URLs module with PUBLIC_BASE_URL configured', () => {
  let db: DB;
  let srv: RunningServer;

  beforeAll(async () => {
    db = openDatabase(':memory:');
    srv = await startServer(
      createApp({
        db,
        env: 'test',
        jwtSecret: JWT_SECRET,
        baseUrl: 'https://snap.link',
      }),
    );
    const response = await fetch(`${srv.baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'public-base@example.com',
        password: 'secure-password',
        name: 'Public Base User',
      }),
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { token: string };
    token = body.token;
  });

  afterAll(async () => {
    await srv.close();
    db.close();
  });

  let token: string;

  it('builds shortUrl from PUBLIC_BASE_URL, ignoring the Host header', async () => {
    const res = await fetch(`${srv.baseUrl}/urls`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'evil.example',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ url: 'https://example.com/' }),
    });
    const body = (await res.json()) as ShortUrlBody;
    expect(body.shortUrl).toBe(`https://snap.link/${body.code}`);

    const list = (await (await fetch(`${srv.baseUrl}/urls`)).json()) as { urls: ShortUrlBody[] };
    expect(list.urls[0]?.shortUrl).toBe(`https://snap.link/${body.code}`);
  });
});

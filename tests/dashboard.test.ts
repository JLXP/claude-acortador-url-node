import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase, type DB } from '../src/db/connection.js';
import { startServer, type RunningServer } from './helpers/server.js';

const JWT_SECRET = 'dashboard-integration-test-secret';
/** Fixed clock: with range=7d the window is [2026-12-15T15:00Z, 2026-12-22T15:00Z). */
const NOW = new Date('2026-12-22T15:00:00.000Z');

interface DashboardBody {
  range: { key: string; days: number; start: string; end: string; timezone: string };
  summary: { totalUrls: number; totalClicks: number; rangeClicks: number; uniqueVisitors: number };
  trend: { current: number; previous: number; changePct: number | null };
  timeline: { date: string; clicks: number }[];
  urls: {
    code: string;
    originalUrl: string;
    shortUrl: string;
    createdAt: string;
    totalClicks: number;
    rangeClicks: number;
    lastClickAt: string | null;
  }[];
  pagination: { limit: number; offset: number; total: number };
}

describe('GET /dashboard', () => {
  let db: DB;
  let srv: RunningServer;
  let accountSeq = 0;

  beforeAll(async () => {
    db = openDatabase(':memory:');
    srv = await startServer(createApp({ db, env: 'test', jwtSecret: JWT_SECRET, now: () => NOW }));
  });

  afterAll(async () => {
    await srv.close();
    db.close();
  });

  beforeEach(() => {
    db.exec('DELETE FROM urls'); // clicks go with them (ON DELETE CASCADE)
  });

  async function registerAccount(): Promise<string> {
    const res = await fetch(`${srv.baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: `dashboard-${++accountSeq}@example.com`,
        password: 'secure-password',
        name: 'Dashboard user',
      }),
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { token: string }).token;
  }

  async function shorten(token: string, url: string): Promise<string> {
    const res = await fetch(`${srv.baseUrl}/urls`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ url }),
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { code: string }).code;
  }

  /** Inserts a click with an explicit timestamp, which a real redirect can't do. */
  function click(code: string, clickedAt: string, ipHash: string): void {
    const result = db
      .prepare('INSERT INTO clicks (url_id, clicked_at, ip_hash) SELECT id, ?, ? FROM urls WHERE code = ?')
      .run(clickedAt, ipHash, code);
    expect(result.changes).toBe(1);
  }

  function getDashboard(token: string | undefined, query = ''): Promise<Response> {
    return fetch(`${srv.baseUrl}/dashboard${query}`, {
      headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
    });
  }

  async function dashboard(token: string, query = ''): Promise<DashboardBody> {
    const res = await getDashboard(token, query);
    expect(res.status).toBe(200);
    return (await res.json()) as DashboardBody;
  }

  describe('authentication', () => {
    it('returns 401 without a token', async () => {
      const res = await getDashboard(undefined);
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: 'Unauthorized' });
    });

    it('returns 401 with an invalid token', async () => {
      const res = await getDashboard('not-a-real-token');
      expect(res.status).toBe(401);
    });

    it('returns 401 with a token signed by another secret', async () => {
      const res = await getDashboard(
        'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIiwiZW1haWwiOiJ4QHguY29tIn0.c2lnbmF0dXJlLWZyb20tb3RoZXI',
      );
      expect(res.status).toBe(401);
    });
  });

  describe('user without URLs', () => {
    it('returns zeros everywhere', async () => {
      const body = await dashboard(await registerAccount());

      expect(body.range).toEqual({
        key: '30d',
        days: 30,
        start: '2026-11-22T15:00:00.000Z',
        end: '2026-12-22T15:00:00.000Z',
        timezone: 'UTC',
      });
      expect(body.summary).toEqual({ totalUrls: 0, totalClicks: 0, rangeClicks: 0, uniqueVisitors: 0 });
      expect(body.trend).toEqual({ current: 0, previous: 0, changePct: null });
      expect(body.urls).toEqual([]);
      expect(body.pagination).toEqual({ limit: 50, offset: 0, total: 0 });
      // 2026-11-22 … 2026-12-22: 31 calendar days touched by the window, all empty.
      expect(body.timeline).toHaveLength(31);
      expect(body.timeline[0]).toEqual({ date: '2026-11-22', clicks: 0 });
      expect(body.timeline.at(-1)).toEqual({ date: '2026-12-22', clicks: 0 });
      expect(body.timeline.every((d) => d.clicks === 0)).toBe(true);
    });

    it('returns zeros for URLs that were never clicked', async () => {
      const token = await registerAccount();
      const code = await shorten(token, 'https://example.com/quiet');

      const body = await dashboard(token, '?range=7d');

      expect(body.summary).toEqual({ totalUrls: 1, totalClicks: 0, rangeClicks: 0, uniqueVisitors: 0 });
      expect(body.trend).toEqual({ current: 0, previous: 0, changePct: null });
      expect(body.urls).toEqual([
        expect.objectContaining({ code, totalClicks: 0, rangeClicks: 0, lastClickAt: null }),
      ]);
    });
  });

  describe('user with URLs and clicks', () => {
    let token: string;
    let a: string;
    let b: string;
    let c: string;

    beforeEach(async () => {
      token = await registerAccount();
      a = await shorten(token, 'https://example.com/a');
      b = await shorten(token, 'https://example.com/b');
      c = await shorten(token, 'https://example.com/c'); // never clicked

      // Current 7d window [12-15T15:00, 12-22T15:00)
      click(a, '2026-12-22T10:00:00.000Z', 'visitor-1');
      click(a, '2026-12-20T08:00:00.000Z', 'visitor-2');
      click(a, '2026-12-15T16:00:00.000Z', 'visitor-1'); // same visitor again
      click(b, '2026-12-21T12:00:00.000Z', 'visitor-2');
      // Previous window [12-08T15:00, 12-15T15:00)
      click(a, '2026-12-10T00:00:00.000Z', 'visitor-3');
      click(b, '2026-12-15T14:59:59.999Z', 'visitor-4'); // 1 ms before the window starts
      // Older than both windows: only in the all-time totals
      click(a, '2026-11-01T00:00:00.000Z', 'visitor-5');

      // Another user's activity must never show up
      const other = await registerAccount();
      const theirs = await shorten(other, 'https://example.com/theirs');
      click(theirs, '2026-12-22T09:00:00.000Z', 'visitor-1');
      click(theirs, '2026-12-22T09:30:00.000Z', 'visitor-9');
    });

    it('returns correct totals and trend', async () => {
      const body = await dashboard(token, '?range=7d');

      expect(body.range).toMatchObject({
        key: '7d',
        days: 7,
        start: '2026-12-15T15:00:00.000Z',
        end: '2026-12-22T15:00:00.000Z',
      });
      expect(body.summary).toEqual({
        totalUrls: 3,
        totalClicks: 7,
        rangeClicks: 4,
        uniqueVisitors: 2, // visitor-1 and visitor-2
      });
      expect(body.trend).toEqual({ current: 4, previous: 2, changePct: 100 });
    });

    it('returns one timeline entry per day, filling gaps with zeros', async () => {
      const body = await dashboard(token, '?range=7d');

      expect(body.timeline).toEqual([
        { date: '2026-12-15', clicks: 1 },
        { date: '2026-12-16', clicks: 0 },
        { date: '2026-12-17', clicks: 0 },
        { date: '2026-12-18', clicks: 0 },
        { date: '2026-12-19', clicks: 0 },
        { date: '2026-12-20', clicks: 1 },
        { date: '2026-12-21', clicks: 1 },
        { date: '2026-12-22', clicks: 1 },
      ]);
      const sum = body.timeline.reduce((total, d) => total + d.clicks, 0);
      expect(sum).toBe(body.summary.rangeClicks);
    });

    it('lists URLs busiest first with per-URL stats', async () => {
      const body = await dashboard(token, '?range=7d');

      expect(body.urls).toEqual([
        {
          code: a,
          originalUrl: 'https://example.com/a',
          shortUrl: `${srv.baseUrl}/${a}`,
          createdAt: expect.any(String),
          expiresAt: null,
          expired: false,
          totalClicks: 5,
          rangeClicks: 3,
          lastClickAt: '2026-12-22T10:00:00.000Z',
        },
        expect.objectContaining({ code: b, totalClicks: 2, rangeClicks: 1, lastClickAt: '2026-12-21T12:00:00.000Z' }),
        expect.objectContaining({ code: c, totalClicks: 0, rangeClicks: 0, lastClickAt: null }),
      ]);
      expect(body.pagination).toEqual({ limit: 50, offset: 0, total: 3 });
    });

    it('widens the window with a longer range', async () => {
      const body = await dashboard(token, '?range=90d');

      expect(body.summary).toMatchObject({ totalClicks: 7, rangeClicks: 7, uniqueVisitors: 5 });
      expect(body.trend).toEqual({ current: 7, previous: 0, changePct: null });
      expect(body.timeline).toHaveLength(91);
    });

    it('paginates the URL list', async () => {
      const body = await dashboard(token, '?range=7d&limit=1&offset=1');

      expect(body.urls.map((u) => u.code)).toEqual([b]);
      expect(body.pagination).toEqual({ limit: 1, offset: 1, total: 3 });
      expect(body.summary.totalUrls).toBe(3); // totals are not affected by paging
    });
  });

  describe('validation', () => {
    it.each([
      ['unknown range', '?range=1y'],
      ['repeated range', '?range=7d&range=30d'],
      ['zero limit', '?limit=0'],
      ['limit over the max', '?limit=101'],
      ['non-numeric limit', '?limit=ten'],
      ['negative offset', '?offset=-1'],
    ])('rejects %s with 400', async (_label, query) => {
      const res = await getDashboard(await registerAccount(), query);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'Bad Request', message: expect.any(String) });
    });
  });
});

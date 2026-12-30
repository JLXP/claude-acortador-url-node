import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase, type DB } from '../src/db/connection.js';
import {
  buildClickInfo,
  deriveClickHashSecret,
  hashIp,
  isBot,
  MAX_USER_AGENT_LENGTH,
  normalizeIp,
  normalizeReferrer,
} from '../src/modules/analytics/click-info.js';
import type { ClicksService } from '../src/modules/analytics/clicks.service.js';
import { redirectRouter } from '../src/modules/urls/urls.routes.js';
import type { UrlsService } from '../src/modules/urls/urls.service.js';
import { startServer, type RunningServer } from './helpers/server.js';

const JWT_SECRET = 'clicks-integration-test-secret';
const CLICK_SECRET = 'clicks-hash-test-secret';
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15';

describe('click-info', () => {
  it.each([
    ['https://www.Twitter.com/some/post?x=1', 'twitter.com'],
    ['http://news.ycombinator.com/', 'news.ycombinator.com'],
    [undefined, null],
    ['', null],
    ['not a url', null],
    ['android-app://com.slack', null],
  ])('normalizeReferrer(%s) = %s', (input, expected) => {
    expect(normalizeReferrer(input)).toBe(expected);
  });

  it('treats IPv4-mapped IPv6 addresses as the plain IPv4 address', () => {
    expect(normalizeIp('::ffff:127.0.0.1')).toBe('127.0.0.1');
    expect(normalizeIp('::1')).toBe('::1');
    expect(hashIp('::ffff:10.0.0.1', 's')).toBe(hashIp('10.0.0.1', 's'));
  });

  it('hashes IPs with a key, never storing the IP itself', () => {
    const hash = hashIp('203.0.113.7', 'secret-a');
    expect(hash).toMatch(/^[\w-]{43}$/);
    expect(hash).not.toContain('203.0.113.7');
    expect(hashIp('203.0.113.7', 'secret-a')).toBe(hash);
    expect(hashIp('203.0.113.7', 'secret-b')).not.toBe(hash);
    expect(hashIp(undefined, 'secret-a')).toBeNull();
  });

  it('truncates long user agents and drops empty ones', () => {
    const info = buildClickInfo({ ip: undefined, referer: undefined, userAgent: 'x'.repeat(2000) }, 's');
    expect(info.userAgent).toHaveLength(MAX_USER_AGENT_LENGTH);
    expect(buildClickInfo({ ip: undefined, referer: undefined, userAgent: ' ' }, 's').userAgent).toBeNull();
  });

  it.each([
    ['Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', true],
    ['facebookexternalhit/1.1', true],
    ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', true],
    ['WhatsApp/2.23.20.0', true],
    [BROWSER_UA, false],
    [undefined, false],
  ])('isBot(%s) = %s', (ua, expected) => {
    expect(isBot(ua)).toBe(expected);
  });

  it('derives a click secret that differs from the JWT secret', () => {
    const derived = deriveClickHashSecret('jwt');
    expect(derived).not.toBe('jwt');
    expect(deriveClickHashSecret('jwt')).toBe(derived);
  });
});

describe('click recording on redirect', () => {
  let db: DB;
  let srv: RunningServer;
  let token: string;

  beforeAll(async () => {
    db = openDatabase(':memory:');
    srv = await startServer(
      createApp({ db, env: 'test', jwtSecret: JWT_SECRET, clickHashSecret: CLICK_SECRET }),
    );
    const res = await fetch(`${srv.baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'clicks@example.com', password: 'secure-password', name: 'Clicks' }),
    });
    token = ((await res.json()) as { token: string }).token;
  });

  afterAll(async () => {
    await srv.close();
    db.close();
  });

  beforeEach(() => {
    db.exec('DELETE FROM urls');
  });

  async function shorten(): Promise<string> {
    const res = await fetch(`${srv.baseUrl}/urls`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ url: 'https://example.com/target' }),
    });
    return ((await res.json()) as { code: string }).code;
  }

  function visit(code: string, init: RequestInit = {}): Promise<Response> {
    return fetch(`${srv.baseUrl}/${code}`, { redirect: 'manual', ...init });
  }

  function clickRows(): { referrer: string | null; user_agent: string | null; ip_hash: string | null }[] {
    return db.prepare('SELECT referrer, user_agent, ip_hash FROM clicks').all() as never;
  }

  it('records one click per GET with normalised data', async () => {
    const code = await shorten();
    const res = await visit(code, {
      headers: { referer: 'https://www.twitter.com/post/1', 'user-agent': BROWSER_UA },
    });

    expect(res.status).toBe(302);
    expect(clickRows()).toEqual([
      { referrer: 'twitter.com', user_agent: BROWSER_UA, ip_hash: hashIp('127.0.0.1', CLICK_SECRET) },
    ]);
  });

  it('does not record HEAD requests', async () => {
    const code = await shorten();
    expect((await visit(code, { method: 'HEAD' })).status).toBe(302);
    expect(clickRows()).toEqual([]);
  });

  it('does not record known bots or link previews', async () => {
    const code = await shorten();
    const res = await visit(code, { headers: { 'user-agent': 'Slackbot-LinkExpanding 1.0' } });
    expect(res.status).toBe(302);
    expect(clickRows()).toEqual([]);
  });

  it('does not record unknown codes', async () => {
    expect((await visit('zzzzzzz')).status).toBe(404);
    expect(clickRows()).toEqual([]);
  });

  it('deletes a URL’s clicks when the URL is deleted', async () => {
    const code = await shorten();
    await visit(code);
    expect(clickRows()).toHaveLength(1);

    const res = await fetch(`${srv.baseUrl}/urls/${code}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(204);
    expect(clickRows()).toEqual([]);
  });

  it('shows real redirects in the dashboard', async () => {
    const code = await shorten();
    await visit(code);
    await visit(code);

    const res = await fetch(`${srv.baseUrl}/dashboard?range=7d`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const body = (await res.json()) as {
      summary: { totalClicks: number; rangeClicks: number; uniqueVisitors: number };
    };
    expect(body.summary).toEqual({ totalUrls: 1, totalClicks: 2, rangeClicks: 2, uniqueVisitors: 1 });
  });
});

describe('redirect when click recording fails', () => {
  it('still redirects and logs the error', async () => {
    const service: UrlsService = {
      shorten: () => {
        throw new Error('unused');
      },
      resolve: (code) => ({ code, originalUrl: 'https://example.com/', createdAt: '', expiresAt: null }),
      list: () => [],
      delete: () => undefined,
    };
    const failing: ClicksService = {
      record: () => {
        throw new Error('disk full');
      },
    };
    const logError = vi.fn();
    const app = express().use(redirectRouter(service, failing, logError));
    const srv = await startServer(app);
    try {
      const res = await fetch(`${srv.baseUrl}/AbCdEfG`, { redirect: 'manual' });
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('https://example.com/');
      expect(logError).toHaveBeenCalledWith(expect.objectContaining({ message: 'disk full' }));
    } finally {
      await srv.close();
    }
  });
});

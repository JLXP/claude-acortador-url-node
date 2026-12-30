import { BadRequestError } from '../../shared/errors/bad-request.js';
import { isExpired } from '../urls/urls.service.js';
import type {
  DashboardDay,
  DashboardRepository,
  DashboardUrlRow,
} from './dashboard.repository.js';

export const RANGES = { '7d': 7, '30d': 30, '90d': 90 } as const;
export type RangeKey = keyof typeof RANGES;
export const DEFAULT_RANGE: RangeKey = '30d';
export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Raw query-string values; anything not a valid string is rejected. */
export interface DashboardQuery {
  range?: unknown;
  limit?: unknown;
  offset?: unknown;
}

/** A URL's stats, plus whether it had expired when the dashboard was built. */
export interface DashboardUrl extends DashboardUrlRow {
  expired: boolean;
}

export interface Dashboard {
  range: {
    key: RangeKey;
    days: number;
    /** Rolling window [start, end): end is now, start is `days` days earlier. */
    start: string;
    end: string;
    timezone: 'UTC';
  };
  summary: {
    totalUrls: number;
    totalClicks: number;
    rangeClicks: number;
    uniqueVisitors: number;
  };
  trend: {
    current: number;
    previous: number;
    /** null when the previous window had no clicks (no meaningful percentage). */
    changePct: number | null;
  };
  /**
   * One entry per UTC calendar day touched by the window, oldest first.
   * The first and last days are partial, so the clicks add up to rangeClicks.
   */
  timeline: DashboardDay[];
  urls: DashboardUrl[];
  pagination: { limit: number; offset: number; total: number };
}

export interface DashboardService {
  get(userId: number, query?: DashboardQuery): Dashboard;
}

function isRangeKey(value: string): value is RangeKey {
  return Object.hasOwn(RANGES, value);
}

export function parseRange(raw: unknown): RangeKey {
  if (raw === undefined) return DEFAULT_RANGE;
  if (typeof raw !== 'string' || !isRangeKey(raw)) {
    throw new BadRequestError(`"range" must be one of ${Object.keys(RANGES).join(', ')}`);
  }
  return raw;
}

function parseInteger(raw: unknown, name: string, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  const value = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new BadRequestError(`"${name}" must be an integer between ${min} and ${max}`);
  }
  return value;
}

export function parseLimit(raw: unknown): number {
  return parseInteger(raw, 'limit', DEFAULT_LIMIT, 1, MAX_LIMIT);
}

export function parseOffset(raw: unknown): number {
  return parseInteger(raw, 'offset', 0, 0, Number.MAX_SAFE_INTEGER);
}

/** Percentage change rounded to one decimal; null when there is no baseline. */
export function changePct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** Every UTC day from start to just before end, with 0 for days missing in `days`. */
export function fillTimeline(start: Date, end: Date, days: readonly DashboardDay[]): DashboardDay[] {
  const counts = new Map(days.map((d) => [d.date, d.clicks]));
  const last = new Date(end.getTime() - 1).toISOString().slice(0, 10);
  const timeline: DashboardDay[] = [];
  const cursor = new Date(`${start.toISOString().slice(0, 10)}T00:00:00.000Z`);
  for (let date = cursor.toISOString().slice(0, 10); date <= last; ) {
    timeline.push({ date, clicks: counts.get(date) ?? 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    date = cursor.toISOString().slice(0, 10);
  }
  return timeline;
}

/**
 * Rolling windows ([now − N days, now) vs the N days before) so that the
 * current, still-running day doesn't make every trend look like a drop.
 * `now` is injectable for deterministic tests.
 */
export function dashboardService(
  repo: DashboardRepository,
  now: () => Date = () => new Date(),
): DashboardService {
  return {
    get(userId, query = {}) {
      const key = parseRange(query.range);
      const limit = parseLimit(query.limit);
      const offset = parseOffset(query.offset);

      const days = RANGES[key];
      const end = now();
      const start = new Date(end.getTime() - days * DAY_MS);
      const prevStart = new Date(start.getTime() - days * DAY_MS);

      const data = repo.load({
        userId,
        start: start.toISOString(),
        end: end.toISOString(),
        prevStart: prevStart.toISOString(),
        limit,
        offset,
      });

      return {
        range: { key, days, start: start.toISOString(), end: end.toISOString(), timezone: 'UTC' },
        summary: {
          totalUrls: data.totals.totalUrls,
          totalClicks: data.totals.totalClicks,
          rangeClicks: data.period.current,
          uniqueVisitors: data.period.uniqueVisitors,
        },
        trend: {
          current: data.period.current,
          previous: data.period.previous,
          changePct: changePct(data.period.current, data.period.previous),
        },
        timeline: fillTimeline(start, end, data.days),
        urls: data.urls.map((url) => ({ ...url, expired: isExpired(url.expiresAt, end) })),
        pagination: { limit, offset, total: data.totals.totalUrls },
      };
    },
  };
}

import type { DB } from '../../db/connection.js';

/** Time windows as ISO-8601 UTC strings; every window is [from, to). */
export interface DashboardWindow {
  userId: number;
  /** Start of the current window. */
  start: string;
  /** End of the current window (now). */
  end: string;
  /** Start of the previous window, of the same length, ending at `start`. */
  prevStart: string;
}

export interface DashboardPage extends DashboardWindow {
  limit: number;
  offset: number;
}

export interface DashboardTotals {
  totalUrls: number;
  totalClicks: number;
}

export interface DashboardPeriod {
  current: number;
  previous: number;
  /** Distinct ip_hash within the current window only (see dashboard plan). */
  uniqueVisitors: number;
}

export interface DashboardDay {
  date: string;
  clicks: number;
}

export interface DashboardUrlRow {
  code: string;
  originalUrl: string;
  createdAt: string;
  expiresAt: string | null;
  totalClicks: number;
  rangeClicks: number;
  lastClickAt: string | null;
}

export interface DashboardData {
  totals: DashboardTotals;
  period: DashboardPeriod;
  /** Only days with at least one click, oldest first. */
  days: DashboardDay[];
  urls: DashboardUrlRow[];
}

export interface DashboardRepository {
  /** Runs every query in one read transaction, so the numbers agree with each other. */
  load(params: DashboardPage): DashboardData;
}

interface TotalsRow {
  total_urls: number;
  total_clicks: number;
}

interface PeriodRow {
  current: number;
  previous: number;
  unique_visitors: number;
}

interface UrlRow {
  code: string;
  original_url: string;
  created_at: string;
  expires_at: string | null;
  total_clicks: number;
  range_clicks: number;
  last_click_at: string | null;
}

export function dashboardRepository(db: DB): DashboardRepository {
  // All-time totals. Each subquery is driven by idx_urls_user_id and,
  // for clicks, counted from idx_clicks_url_time without touching the table.
  const totalsStmt = db.prepare<[{ userId: number }], TotalsRow>(`
    SELECT
      (SELECT COUNT(*) FROM urls WHERE user_id = @userId) AS total_urls,
      (SELECT COUNT(*)
         FROM clicks c JOIN urls r ON r.id = c.url_id
        WHERE r.user_id = @userId)                       AS total_clicks
  `);

  // Current vs previous window in one range scan of [prevStart, end).
  // Unique visitors are limited to the current window: an all-time
  // COUNT(DISTINCT) grows without bound (≈1.2 s at 1M clicks).
  const periodStmt = db.prepare<[DashboardWindow], PeriodRow>(`
    SELECT
      COALESCE(SUM(c.clicked_at >= @start), 0)                       AS current,
      COALESCE(SUM(c.clicked_at <  @start), 0)                       AS previous,
      COUNT(DISTINCT CASE WHEN c.clicked_at >= @start THEN c.ip_hash END) AS unique_visitors
    FROM clicks c JOIN urls r ON r.id = c.url_id
    WHERE r.user_id = @userId
      AND c.clicked_at >= @prevStart
      AND c.clicked_at <  @end
  `);

  // Clicks per UTC day inside the current window. Empty days are filled in by the service.
  const daysStmt = db.prepare<[DashboardWindow], DashboardDay>(`
    SELECT date(c.clicked_at) AS date, COUNT(*) AS clicks
    FROM clicks c JOIN urls r ON r.id = c.url_id
    WHERE r.user_id = @userId
      AND c.clicked_at >= @start
      AND c.clicked_at <  @end
    GROUP BY date(c.clicked_at)
    ORDER BY date(c.clicked_at)
  `);

  // One page of URLs, busiest in the window first; ties broken by newest.
  const urlsStmt = db.prepare<[DashboardPage], UrlRow>(`
    SELECT
      r.code,
      r.original_url,
      r.created_at,
      r.expires_at,
      COUNT(c.id)                                                     AS total_clicks,
      COALESCE(SUM(c.clicked_at >= @start AND c.clicked_at < @end), 0) AS range_clicks,
      MAX(c.clicked_at)                                               AS last_click_at
    FROM urls r LEFT JOIN clicks c ON c.url_id = r.id
    WHERE r.user_id = @userId
    GROUP BY r.id
    ORDER BY range_clicks DESC, r.id DESC
    LIMIT @limit OFFSET @offset
  `);

  const load = db.transaction((params: DashboardPage): DashboardData => {
    const window: DashboardWindow = {
      userId: params.userId,
      start: params.start,
      end: params.end,
      prevStart: params.prevStart,
    };
    const totals = totalsStmt.get({ userId: params.userId });
    const period = periodStmt.get(window);
    if (!totals || !period) throw new Error('Aggregate query returned no row');

    return {
      totals: { totalUrls: totals.total_urls, totalClicks: totals.total_clicks },
      period: {
        current: period.current,
        previous: period.previous,
        uniqueVisitors: period.unique_visitors,
      },
      days: daysStmt.all(window),
      urls: urlsStmt.all(params).map((row) => ({
        code: row.code,
        originalUrl: row.original_url,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        totalClicks: row.total_clicks,
        rangeClicks: row.range_clicks,
        lastClickAt: row.last_click_at,
      })),
    };
  });

  return { load: (params) => load(params) };
}

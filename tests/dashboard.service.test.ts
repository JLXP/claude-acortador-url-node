import { describe, expect, it } from 'vitest';
import type { DashboardData, DashboardPage, DashboardRepository } from '../src/modules/dashboard/dashboard.repository.js';
import { changePct, dashboardService, fillTimeline } from '../src/modules/dashboard/dashboard.service.js';
import { BadRequestError } from '../src/shared/errors/bad-request.js';

const EMPTY: DashboardData = {
  totals: { totalUrls: 0, totalClicks: 0 },
  period: { current: 0, previous: 0, uniqueVisitors: 0 },
  days: [],
  urls: [],
};

function fakeRepo(data: DashboardData = EMPTY): DashboardRepository & { calls: DashboardPage[] } {
  const calls: DashboardPage[] = [];
  return {
    calls,
    load(params) {
      calls.push(params);
      return data;
    },
  };
}

describe('dashboardService', () => {
  it('computes rolling windows from the injected clock', () => {
    const repo = fakeRepo();
    dashboardService(repo, () => new Date('2026-12-22T15:00:00.000Z')).get(7, { range: '7d' });

    expect(repo.calls).toEqual([
      {
        userId: 7,
        start: '2026-12-15T15:00:00.000Z',
        end: '2026-12-22T15:00:00.000Z',
        prevStart: '2026-12-08T15:00:00.000Z',
        limit: 50,
        offset: 0,
      },
    ]);
  });

  it('defaults to 30d, limit 50, offset 0', () => {
    const repo = fakeRepo();
    const result = dashboardService(repo, () => new Date('2026-12-22T00:00:00.000Z')).get(1);

    expect(result.range.key).toBe('30d');
    expect(repo.calls[0]).toMatchObject({ limit: 50, offset: 0, start: '2026-11-22T00:00:00.000Z' });
  });

  it('maps repository data into summary, trend and pagination', () => {
    const repo = fakeRepo({
      totals: { totalUrls: 4, totalClicks: 20 },
      period: { current: 1, previous: 3, uniqueVisitors: 1 },
      days: [{ date: '2026-12-20', clicks: 1 }],
      urls: [],
    });
    const result = dashboardService(repo, () => new Date('2026-12-22T15:00:00.000Z')).get(1, {
      range: '7d',
      limit: '10',
      offset: '20',
    });

    expect(result.summary).toEqual({ totalUrls: 4, totalClicks: 20, rangeClicks: 1, uniqueVisitors: 1 });
    expect(result.trend).toEqual({ current: 1, previous: 3, changePct: -66.7 });
    expect(result.pagination).toEqual({ limit: 10, offset: 20, total: 4 });
    expect(result.timeline.find((d) => d.date === '2026-12-20')).toEqual({ date: '2026-12-20', clicks: 1 });
  });

  it.each([
    [{ range: '1y' }],
    [{ range: ['7d', '30d'] }],
    [{ range: 'toString' }],
    [{ limit: '0' }],
    [{ limit: '101' }],
    [{ limit: '1.5' }],
    [{ offset: '-1' }],
    [{ offset: 'abc' }],
  ])('rejects invalid query %o', (query) => {
    const service = dashboardService(fakeRepo());
    expect(() => service.get(1, query)).toThrow(BadRequestError);
  });
});

describe('changePct', () => {
  it.each([
    [4, 2, 100],
    [1, 3, -66.7],
    [5, 5, 0],
    [0, 4, -100],
    [7, 0, null],
    [0, 0, null],
  ])('changePct(%i, %i) = %s', (current, previous, expected) => {
    expect(changePct(current, previous)).toBe(expected);
  });
});

describe('fillTimeline', () => {
  it('fills every day touched by a window with zeros where missing', () => {
    const timeline = fillTimeline(
      new Date('2026-12-15T15:00:00.000Z'),
      new Date('2026-12-18T15:00:00.000Z'),
      [{ date: '2026-12-17', clicks: 3 }],
    );
    expect(timeline).toEqual([
      { date: '2026-12-15', clicks: 0 },
      { date: '2026-12-16', clicks: 0 },
      { date: '2026-12-17', clicks: 3 },
      { date: '2026-12-18', clicks: 0 },
    ]);
  });

  it('does not add an empty day when the window ends exactly at midnight', () => {
    const timeline = fillTimeline(
      new Date('2026-12-15T00:00:00.000Z'),
      new Date('2026-12-22T00:00:00.000Z'),
      [],
    );
    expect(timeline).toHaveLength(7);
    expect(timeline.at(-1)?.date).toBe('2026-12-21');
  });

  it('crosses month and year boundaries', () => {
    const timeline = fillTimeline(
      new Date('2026-12-30T12:00:00.000Z'),
      new Date('2027-01-02T12:00:00.000Z'),
      [],
    );
    expect(timeline.map((d) => d.date)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
});

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase, type DB } from '../src/db/connection.js';
import { startServer, type RunningServer } from './helpers/server.js';

describe('request logger', () => {
  let db: DB;
  let srv: RunningServer;
  const log = vi.fn<(line: string) => void>();

  beforeAll(async () => {
    db = openDatabase(':memory:');
    srv = await startServer(createApp({ db, env: 'test', logRequest: log }));
  });

  afterAll(async () => {
    await srv.close();
    db.close();
  });

  /** The log fires on 'finish', which can land just after the client gets the response. */
  async function lastLine(): Promise<string> {
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    const line = log.mock.calls.at(-1)?.[0];
    log.mockClear();
    return line ?? '';
  }

  it('logs method, path, status and duration', async () => {
    await fetch(`${srv.baseUrl}/health`);
    expect(await lastLine()).toMatch(/^GET \/health → 200 \(\d+ms\)$/);
  });

  it('logs 404s too', async () => {
    await fetch(`${srv.baseUrl}/nope`);
    expect(await lastLine()).toMatch(/^GET \/nope → 404 \(\d+ms\)$/);
  });

  it('does not log the query string or the body', async () => {
    await fetch(`${srv.baseUrl}/health?token=secret123`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'hunter2' }),
    });
    const line = await lastLine();
    expect(line).toMatch(/^POST \/health → 404 \(\d+ms\)$/);
    expect(line).not.toMatch(/secret123|hunter2|password/);
  });

  it('logs exactly once per request', async () => {
    await fetch(`${srv.baseUrl}/health`);
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(log).toHaveBeenCalledTimes(1);
    log.mockClear();
  });
});

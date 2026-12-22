import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDatabase, type DB } from '../src/db/connection.js';
import { startServer, type RunningServer } from './helpers/server.js';

const JWT_SECRET = 'integration-test-secret';

describe('authentication HTTP endpoints', () => {
  let db: DB;
  let server: RunningServer;

  beforeAll(async () => {
    db = openDatabase(':memory:');
    server = await startServer(createApp({ db, env: 'test', jwtSecret: JWT_SECRET }));
  });

  afterAll(async () => {
    await server.close();
    db.close();
  });

  async function post(path: string, body: unknown): Promise<Response> {
    return fetch(`${server.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function register(email: string): Promise<void> {
    const response = await post('/auth/register', {
      email,
      password: 'secure-password',
      name: 'Test User',
    });
    expect(response.status).toBe(201);
  }

  it('registers over HTTP and returns a public user and JWT', async () => {
    const response = await post('/auth/register', {
      email: '  HTTP.User@Example.com ',
      password: 'secure-password',
      name: 'HTTP User',
    });
    const body = (await response.json()) as {
      user: Record<string, unknown>;
      token: string;
    };

    expect(response.status).toBe(201);
    expect(body.user).toMatchObject({
      email: 'http.user@example.com',
      name: 'HTTP User',
    });
    expect(body.user).not.toHaveProperty('passwordHash');
    expect(typeof body.token).toBe('string');
    expect(jwt.verify(body.token, JWT_SECRET)).toMatchObject({
      email: 'http.user@example.com',
    });
  });

  it('returns 400 for an invalid email', async () => {
    const response = await post('/auth/register', {
      email: 'not-an-email',
      password: 'secure-password',
      name: 'Test User',
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'Bad Request' });
  });

  it('returns 400 for a password shorter than eight characters', async () => {
    const response = await post('/auth/register', {
      email: 'short.password@example.com',
      password: 'short',
      name: 'Test User',
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'Bad Request' });
  });

  it('returns 409 when registering an existing email', async () => {
    await register('duplicate@example.com');

    const response = await post('/auth/register', {
      email: 'DUPLICATE@example.com',
      password: 'secure-password',
      name: 'Test User',
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'Conflict' });
  });

  it('logs in over HTTP and returns a public user and JWT', async () => {
    await register('login@example.com');

    const response = await post('/auth/login', {
      email: 'login@example.com',
      password: 'secure-password',
    });
    const body = (await response.json()) as {
      user: Record<string, unknown>;
      token: string;
    };

    expect(response.status).toBe(200);
    expect(body.user).toMatchObject({ email: 'login@example.com', name: 'Test User' });
    expect(body.user).not.toHaveProperty('passwordHash');
    expect(typeof body.token).toBe('string');
  });

  it('returns 401 for incorrect credentials', async () => {
    await register('wrong.password@example.com');

    const response = await post('/auth/login', {
      email: 'wrong.password@example.com',
      password: 'incorrect-password',
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: 'Unauthorized',
      message: 'Invalid email or password',
    });
  });

  it('normalizes login email to lowercase', async () => {
    await register('uppercase.login@example.com');

    const response = await post('/auth/login', {
      email: 'UPPERCASE.LOGIN@EXAMPLE.COM',
      password: 'secure-password',
    });
    const body = (await response.json()) as { user: { email: string }; token: string };

    expect(response.status).toBe(200);
    expect(body.user.email).toBe('uppercase.login@example.com');
    expect(typeof body.token).toBe('string');
  });

  it('returns 401 for a nonexistent account', async () => {
    const response = await post('/auth/login', {
      email: 'missing@example.com',
      password: 'secure-password',
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'Unauthorized' });
  });
});

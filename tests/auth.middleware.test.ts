import express from 'express';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { requireAuth } from '../src/modules/auth/auth.middleware.js';
import { errorHandler } from '../src/shared/middleware/error-handler.js';
import { startServer, type RunningServer } from './helpers/server.js';

const JWT_SECRET = 'middleware-integration-test-secret';

describe('requireAuth HTTP middleware', () => {
  let server: RunningServer;

  beforeAll(async () => {
    const app = express();
    app.get('/protected', requireAuth(JWT_SECRET), (req, res) => {
      res.json({ user: req.user });
    });
    app.use(errorHandler({ exposeErrors: true }));
    server = await startServer(app);
  });

  afterAll(async () => {
    await server.close();
  });

  it('passes a valid token and attaches the user to the request', async () => {
    const token = jwt.sign({ sub: '42', email: 'user@example.com' }, JWT_SECRET, {
      expiresIn: '1h',
    });
    const response = await fetch(`${server.baseUrl}/protected`, {
      headers: { authorization: `Bearer ${token}` },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: { id: 42, email: 'user@example.com' },
    });
  });

  it('returns 401 when the request has no token', async () => {
    const response = await fetch(`${server.baseUrl}/protected`);

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'Unauthorized' });
  });

  it.each([
    ['expired', () => jwt.sign({ sub: '42', email: 'user@example.com' }, JWT_SECRET, { expiresIn: -1 })],
    ['malformed', () => 'not-a-jwt'],
  ])('returns 401 for a %s token', async (_label, createToken) => {
    const response = await fetch(`${server.baseUrl}/protected`, {
      headers: { authorization: `Bearer ${createToken()}` },
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'Unauthorized' });
  });
});

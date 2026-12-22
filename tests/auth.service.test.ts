import bcrypt from 'bcryptjs';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from '../src/db/connection.js';
import { authRepository } from '../src/modules/auth/auth.repository.js';
import { authService, type AuthService } from '../src/modules/auth/auth.service.js';

const JWT_SECRET = 'test-secret-for-auth-service';

describe('authService', () => {
  let db: DB;
  let service: AuthService;

  beforeEach(() => {
    db = openDatabase(':memory:');
    service = authService(authRepository(db), JWT_SECRET);
  });

  afterEach(() => {
    db.close();
  });

  it('registers a user with a normalized email and returns a JWT valid for 24 hours', async () => {
    const { user: registeredUser, token } = await service.register(
      '  Alice@Example.com ',
      'secure-password',
      'Alice',
    );
    const user = db
      .prepare('SELECT email, password_hash FROM users WHERE email = ?')
      .get('alice@example.com') as { email: string; password_hash: string } | undefined;

    expect(registeredUser.email).toBe('alice@example.com');
    expect(user?.email).toBe('alice@example.com');
    expect(user?.password_hash).not.toBe('secure-password');
    await expect(bcrypt.compare('secure-password', user?.password_hash ?? '')).resolves.toBe(true);

    const payload = jwt.verify(token, JWT_SECRET) as JwtPayload;
    expect(payload.email).toBe('alice@example.com');
    expect(payload.exp! - payload.iat!).toBe(24 * 60 * 60);
  });

  it('fails to register an email that already exists, ignoring case', async () => {
    await service.register('Alice@Example.com', 'secure-password', 'Alice');
    await expect(
      service.register('alice@example.com', 'another-password', 'Another Alice'),
    ).rejects.toThrow('Email is already registered');
  });

  it('logs in with valid credentials and returns a JWT', async () => {
    await service.register('alice@example.com', 'secure-password', 'Alice');

    const { token } = await service.login('alice@example.com', 'secure-password');

    expect(jwt.verify(token, JWT_SECRET)).toMatchObject({ email: 'alice@example.com' });
  });

  it('fails to log in with an incorrect password', async () => {
    await service.register('alice@example.com', 'secure-password', 'Alice');

    await expect(service.login('alice@example.com', 'wrong-password')).rejects.toThrow(
      'Invalid email or password',
    );
  });

  it('fails to log in when the email does not exist', async () => {
    await expect(service.login('missing@example.com', 'secure-password')).rejects.toThrow(
      'Invalid email or password',
    );
  });

  it('logs in when the email is uppercase', async () => {
    await service.register('alice@example.com', 'secure-password', 'Alice');

    const { token } = await service.login('ALICE@EXAMPLE.COM', 'secure-password');

    expect(jwt.verify(token, JWT_SECRET)).toMatchObject({ email: 'alice@example.com' });
  });
});

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { BadRequestError } from '../../shared/errors/bad-request.js';
import type { AuthRepository } from './auth.repository.js';

const PASSWORD_HASH_ROUNDS = 10;

class InvalidCredentialsError extends Error {
  readonly status = 401;
  readonly expose = true;

  constructor() {
    super('Invalid email or password');
    this.name = 'InvalidCredentialsError';
  }
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

export interface AuthService {
  register(email: string, password: string, name: string): Promise<string>;
  login(email: string, password: string): Promise<string>;
}

export function authService(repo: AuthRepository, jwtSecret: string): AuthService {
  return {
    async register(email, password, name) {
      const normalizedEmail = email.trim().toLowerCase();
      const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_ROUNDS);

      let user;
      try {
        user = repo.insert(normalizedEmail, passwordHash, name);
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new BadRequestError('Email is already registered');
        }
        throw err;
      }

      return jwt.sign({ sub: user.id, email: user.email }, jwtSecret, { expiresIn: '24h' });
    },
    async login(email, password) {
      const normalizedEmail = email.trim().toLowerCase();
      const user = repo.findByEmail(normalizedEmail);
      if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
        throw new InvalidCredentialsError();
      }

      return jwt.sign({ sub: user.id, email: user.email }, jwtSecret, { expiresIn: '24h' });
    },
  };
}

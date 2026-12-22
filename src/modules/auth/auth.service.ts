import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { ConflictError } from '../../shared/errors/conflict.js';
import { UnauthorizedError } from '../../shared/errors/unauthorized.js';
import type { AuthRepository, User } from './auth.repository.js';

const PASSWORD_HASH_ROUNDS = 10;

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

export interface AuthService {
  register(email: string, password: string, name: string): Promise<AuthResult>;
  login(email: string, password: string): Promise<AuthResult>;
}

export interface AuthResult {
  user: User;
  token: string;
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
          throw new ConflictError('Email is already registered');
        }
        throw err;
      }

      const token = jwt.sign({ sub: String(user.id), email: user.email }, jwtSecret, {
        expiresIn: '24h',
      });
      return { user, token };
    },
    async login(email, password) {
      const normalizedEmail = email.trim().toLowerCase();
      const user = repo.findByEmail(normalizedEmail);
      if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
        throw new UnauthorizedError('Invalid email or password');
      }

      const { passwordHash: _passwordHash, ...publicUser } = user;
      const token = jwt.sign({ sub: String(user.id), email: user.email }, jwtSecret, {
        expiresIn: '24h',
      });
      return { user: publicUser, token };
    },
  };
}

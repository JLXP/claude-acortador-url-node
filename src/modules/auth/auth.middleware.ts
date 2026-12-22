import type { RequestHandler } from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { UnauthorizedError } from '../../shared/errors/unauthorized.js';

export interface AuthenticatedUser {
  id: number;
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function requireAuth(jwtSecret: string): RequestHandler {
  return (req, _res, next) => {
    const match = req.get('authorization')?.match(/^Bearer\s+(\S+)$/i);
    const token = match?.[1];
    if (!token) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }

    let payload: string | JwtPayload;
    try {
      payload = jwt.verify(token, jwtSecret);
    } catch (err) {
      if (err instanceof jwt.JsonWebTokenError) {
        next(new UnauthorizedError('Invalid or expired token'));
        return;
      }
      next(err);
      return;
    }

    const subject = typeof payload === 'string' ? undefined : payload.sub;
    const email = typeof payload === 'string' ? undefined : payload['email'];
    const id = typeof subject === 'string' ? Number(subject) : NaN;
    if (
      typeof subject !== 'string' ||
      !/^[1-9]\d*$/.test(subject) ||
      !Number.isSafeInteger(id) ||
      typeof email !== 'string'
    ) {
      next(new UnauthorizedError('Invalid or expired token'));
      return;
    }

    req.user = { id, email };
    next();
  };
}

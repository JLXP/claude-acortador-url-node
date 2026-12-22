import { Router } from 'express';
import { BadRequestError } from '../../shared/errors/bad-request.js';
import type { AuthService } from './auth.service.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

interface RegisterBody {
  email: string;
  password: string;
  name: string;
}

interface LoginBody {
  email: string;
  password: string;
}

function requestBody(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new BadRequestError('Request body must be a JSON object');
  }
  return value as Record<string, unknown>;
}

function validateEmail(value: unknown): string {
  if (typeof value !== 'string' || !EMAIL_PATTERN.test(value.trim())) {
    throw new BadRequestError('"email" must be a valid email address');
  }
  return value.trim();
}

function validatePassword(value: unknown, requireMinimumLength: boolean): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new BadRequestError('"password" is required');
  }
  if (requireMinimumLength && value.length < MIN_PASSWORD_LENGTH) {
    throw new BadRequestError(`"password" must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  return value;
}

function registerBody(value: unknown): RegisterBody {
  const body = requestBody(value);
  const email = validateEmail(body['email']);
  const password = validatePassword(body['password'], true);
  const name = body['name'];
  if (typeof name !== 'string' || name.trim() === '') {
    throw new BadRequestError('"name" is required');
  }
  return { email, password, name: name.trim() };
}

function loginBody(value: unknown): LoginBody {
  const body = requestBody(value);
  return {
    email: validateEmail(body['email']),
    password: validatePassword(body['password'], false),
  };
}

export function authRouter(service: AuthService): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    const { email, password, name } = registerBody(req.body);
    const result = await service.register(email, password, name);
    res.status(201).json(result);
  });

  router.post('/login', async (req, res) => {
    const { email, password } = loginBody(req.body);
    const result = await service.login(email, password);
    res.json(result);
  });

  return router;
}

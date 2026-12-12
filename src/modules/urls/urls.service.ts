import { randomInt } from 'node:crypto';
import { BadRequestError } from '../../shared/errors/bad-request.js';
import type { ShortUrl, UrlsRepository } from './urls.repository.js';

export const CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const CODE_LENGTH = 7;
/** Matches codes this service can produce. Used by the redirect route. */
export const CODE_PATTERN = new RegExp(`^[0-9A-Za-z]{${CODE_LENGTH}}$`);
export const MAX_URL_LENGTH = 2048;
const MAX_ATTEMPTS = 5;

/** Uniform random base62 code from a CSPRNG (randomInt avoids modulo bias). */
export function generateCode(length: number = CODE_LENGTH): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

/** Returns the normalised URL, or throws BadRequestError. Only http(s) is allowed. */
export function validateUrl(input: unknown): string {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new BadRequestError('"url" is required and must be a string');
  }
  const value = input.trim();
  if (value.length > MAX_URL_LENGTH) {
    throw new BadRequestError(`"url" must be at most ${MAX_URL_LENGTH} characters`);
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new BadRequestError('"url" must be a valid absolute URL');
  }
  // Blocks javascript:, data:, file: and similar schemes.
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestError('"url" must use http or https');
  }
  return parsed.href;
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

export interface UrlsService {
  shorten(url: unknown): ShortUrl;
  resolve(code: string): ShortUrl | undefined;
  list(): ShortUrl[];
}

export function urlsService(
  repo: UrlsRepository,
  newCode: () => string = generateCode,
): UrlsService {
  return {
    shorten(url) {
      const originalUrl = validateUrl(url);
      // Collisions are rare (62^7 ≈ 3.5e12 codes); retry a few times on a clash.
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
          return repo.insert(newCode(), originalUrl);
        } catch (err) {
          if (!isUniqueViolation(err)) throw err;
        }
      }
      throw new Error(`Could not generate a unique code after ${MAX_ATTEMPTS} attempts`);
    },
    resolve(code) {
      return CODE_PATTERN.test(code) ? repo.findByCode(code) : undefined;
    },
    list() {
      return repo.listAll();
    },
  };
}

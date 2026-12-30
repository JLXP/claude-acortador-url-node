import { randomInt } from 'node:crypto';
import { BadRequestError } from '../../shared/errors/bad-request.js';
import { ConflictError } from '../../shared/errors/conflict.js';
import { ForbiddenError } from '../../shared/errors/forbidden.js';
import { NotFoundError } from '../../shared/errors/not-found.js';
import type { ShortUrl, UrlsRepository } from './urls.repository.js';

export const CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const CODE_LENGTH = 7;
/** Matches codes this service generates. */
export const CODE_PATTERN = new RegExp(`^[0-9A-Za-z]{${CODE_LENGTH}}$`);
/** Custom aliases. Every generated code matches too, so lookups use this pattern. */
export const ALIAS_PATTERN = /^[0-9A-Za-z_-]{3,32}$/;
/** First path segments used by the app itself; Express matches them case-insensitively. */
export const RESERVED_ALIASES: ReadonlySet<string> = new Set([
  'app',
  'auth',
  'dashboard',
  'health',
  'urls',
]);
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

/**
 * Returns the alias, or throws BadRequestError if malformed. Reserved words
 * are a ConflictError, like any other alias that is not available.
 */
export function validateAlias(input: unknown): string {
  if (typeof input !== 'string' || !ALIAS_PATTERN.test(input)) {
    throw new BadRequestError(
      '"alias" must be 3 to 32 characters: letters, numbers, hyphens or underscores',
    );
  }
  if (RESERVED_ALIASES.has(input.toLowerCase())) {
    throw new ConflictError('"alias" is not available');
  }
  return input;
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

export interface UrlsService {
  /** Uses `alias` as the code when given; otherwise generates one. */
  shorten(url: unknown, userId: number, alias?: unknown): ShortUrl;
  resolve(code: string): ShortUrl | undefined;
  list(): ShortUrl[];
  delete(code: string, userId: number): void;
}

export function urlsService(
  repo: UrlsRepository,
  newCode: () => string = generateCode,
): UrlsService {
  return {
    shorten(url, userId, alias) {
      const originalUrl = validateUrl(url);
      if (alias !== undefined) {
        const code = validateAlias(alias);
        try {
          return repo.insert(code, originalUrl, userId);
        } catch (err) {
          if (isUniqueViolation(err)) throw new ConflictError('"alias" is not available');
          throw err;
        }
      }
      // Collisions are rare (62^7 ≈ 3.5e12 codes); retry a few times on a clash.
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
          return repo.insert(newCode(), originalUrl, userId);
        } catch (err) {
          if (!isUniqueViolation(err)) throw err;
        }
      }
      throw new Error(`Could not generate a unique code after ${MAX_ATTEMPTS} attempts`);
    },
    resolve(code) {
      return ALIAS_PATTERN.test(code) ? repo.findByCode(code) : undefined;
    },
    list() {
      return repo.listAll();
    },
    delete(code, userId) {
      if (!ALIAS_PATTERN.test(code)) throw new NotFoundError('URL not found');
      const ownerId = repo.findOwnerIdByCode(code);
      if (ownerId === undefined) throw new NotFoundError('URL not found');
      if (ownerId !== userId) throw new ForbiddenError('You do not own this URL');
      if (!repo.deleteByCodeAndOwner(code, userId)) throw new NotFoundError('URL not found');
    },
  };
}

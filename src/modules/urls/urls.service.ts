import { randomInt } from 'node:crypto';
import { BadRequestError } from '../../shared/errors/bad-request.js';
import { ConflictError } from '../../shared/errors/conflict.js';
import { ForbiddenError } from '../../shared/errors/forbidden.js';
import { GoneError } from '../../shared/errors/gone.js';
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

/** Date and time with an explicit zone, so it can't depend on the server's own. */
const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Returns the expiration normalised to ISO-8601 UTC, or throws BadRequestError. */
export function validateExpiresAt(input: unknown, now: Date): string {
  const match = typeof input === 'string' ? ISO_DATE_TIME.exec(input) : null;
  const time = match ? Date.parse(match[0]) : NaN;
  // Date.parse may roll 30 February over to March; reject it instead.
  const day = match ? new Date(`${match[1]}-${match[2]}-01T00:00:00Z`) : undefined;
  day?.setUTCDate(Number(match?.[3]));
  if (Number.isNaN(time) || day?.getUTCMonth() !== Number(match?.[2]) - 1) {
    throw new BadRequestError(
      '"expiresAt" must be an ISO-8601 date and time with a time zone, e.g. 2027-01-31T18:00:00Z',
    );
  }
  if (time <= now.getTime()) {
    throw new BadRequestError('"expiresAt" must be in the future');
  }
  return new Date(time).toISOString();
}

/** Expired from the exact instant of `expiresAt` onwards. */
export function isExpired(expiresAt: string | null, now: Date): boolean {
  return expiresAt !== null && Date.parse(expiresAt) <= now.getTime();
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === 'SQLITE_CONSTRAINT_UNIQUE'
  );
}

/** Raw request values; undefined means "not given". */
export interface ShortenOptions {
  /** Used as the code; without it, one is generated. */
  alias?: unknown;
  /** Without it, the URL never expires. */
  expiresAt?: unknown;
}

export interface UrlsService {
  shorten(url: unknown, userId: number, options?: ShortenOptions): ShortUrl;
  /** Throws GoneError if the URL has expired. */
  resolve(code: string): ShortUrl | undefined;
  list(): ShortUrl[];
  delete(code: string, userId: number): void;
}

export function urlsService(
  repo: UrlsRepository,
  newCode: () => string = generateCode,
  now: () => Date = () => new Date(),
): UrlsService {
  return {
    shorten(url, userId, { alias, expiresAt: rawExpiresAt } = {}) {
      const originalUrl = validateUrl(url);
      const expiresAt = rawExpiresAt === undefined ? null : validateExpiresAt(rawExpiresAt, now());
      if (alias !== undefined) {
        const code = validateAlias(alias);
        try {
          return repo.insert(code, originalUrl, userId, expiresAt);
        } catch (err) {
          if (isUniqueViolation(err)) throw new ConflictError('"alias" is not available');
          throw err;
        }
      }
      // Collisions are rare (62^7 ≈ 3.5e12 codes); retry a few times on a clash.
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
          return repo.insert(newCode(), originalUrl, userId, expiresAt);
        } catch (err) {
          if (!isUniqueViolation(err)) throw err;
        }
      }
      throw new Error(`Could not generate a unique code after ${MAX_ATTEMPTS} attempts`);
    },
    resolve(code) {
      const found = ALIAS_PATTERN.test(code) ? repo.findByCode(code) : undefined;
      if (found && isExpired(found.expiresAt, now())) {
        throw new GoneError('This short URL has expired');
      }
      return found;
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

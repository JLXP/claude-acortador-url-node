import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

export const ENVIRONMENTS = ['development', 'production', 'test'] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

export interface AppConfig {
  readonly env: Environment;
  readonly isProduction: boolean;
  readonly port: number;
  readonly jwtSecret: string;
  readonly database: {
    /** File name inside the data directory, or ":memory:". */
    readonly name: string;
    /** Resolved path passed to better-sqlite3. */
    readonly path: string;
  };
  /**
   * Public origin (and optional path prefix) used to build short links,
   * e.g. "https://snap.link". No trailing slash. When undefined, links are
   * built from the incoming request's protocol and Host header.
   */
  readonly baseUrl: string | undefined;
  /**
   * Secret for hashing visitor IPs in click analytics (CLICK_HASH_SECRET).
   * When undefined, the app derives one from jwtSecret.
   */
  readonly clickHashSecret: string | undefined;
}

/** Variables that must be set explicitly when NODE_ENV=production. */
export const REQUIRED_IN_PRODUCTION = ['PORT', 'DATABASE_NAME', 'JWT_SECRET'] as const;

const DEFAULTS = {
  env: 'development',
  port: 3000,
  databaseName: 'snap.db',
  dataDir: 'data',
} as const;

export class ConfigError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Invalid configuration:\n  - ${problems.join('\n  - ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

type Env = Readonly<Record<string, string | undefined>>;

/** Returns the variable, treating unset and empty/blank values as missing. */
function read(env: Env, key: string): string | undefined {
  const value = env[key]?.trim();
  return value === undefined || value === '' ? undefined : value;
}

function isEnvironment(value: string): value is Environment {
  return (ENVIRONMENTS as readonly string[]).includes(value);
}

/** Normalises PUBLIC_BASE_URL (drops trailing slashes), or returns undefined if invalid. */
function parseBaseUrl(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  if (url.search !== '' || url.hash !== '' || value.includes('?') || value.includes('#')) {
    return undefined;
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

/**
 * Builds the configuration from environment variables. Collects every
 * problem and throws a single ConfigError so all of them show up at once.
 */
export function loadConfig(env: Env = process.env): AppConfig {
  const problems: string[] = [];

  const rawEnv = read(env, 'NODE_ENV') ?? DEFAULTS.env;
  let appEnv: Environment = DEFAULTS.env;
  if (isEnvironment(rawEnv)) {
    appEnv = rawEnv;
  } else {
    problems.push(`NODE_ENV must be one of ${ENVIRONMENTS.join(', ')} (got "${rawEnv}")`);
  }

  if (appEnv === 'production') {
    for (const key of REQUIRED_IN_PRODUCTION) {
      if (read(env, key) === undefined) {
        problems.push(`${key} is required in production`);
      }
    }
  }

  const rawPort = read(env, 'PORT');
  let port: number = DEFAULTS.port;
  if (rawPort !== undefined) {
    port = Number(rawPort);
    if (!/^\d+$/.test(rawPort) || port < 0 || port > 65535) {
      problems.push(`PORT must be an integer between 0 and 65535 (got "${rawPort}")`);
    }
  }

  const configuredJwtSecret = read(env, 'JWT_SECRET');
  const jwtSecret = configuredJwtSecret ?? randomBytes(32).toString('base64url');

  const databaseName = read(env, 'DATABASE_NAME') ?? DEFAULTS.databaseName;
  if (databaseName !== ':memory:' && /[\\/]/.test(databaseName)) {
    problems.push(`DATABASE_NAME must be a file name, not a path (got "${databaseName}")`);
  }

  const rawBaseUrl = read(env, 'PUBLIC_BASE_URL');
  let baseUrl: string | undefined;
  if (rawBaseUrl !== undefined) {
    baseUrl = parseBaseUrl(rawBaseUrl);
    if (baseUrl === undefined) {
      problems.push(
        `PUBLIC_BASE_URL must be an absolute http(s) URL without query or fragment (got "${rawBaseUrl}")`,
      );
    }
  }

  if (problems.length > 0) {
    throw new ConfigError(problems);
  }

  return Object.freeze({
    env: appEnv,
    isProduction: appEnv === 'production',
    port,
    jwtSecret,
    database: Object.freeze({
      name: databaseName,
      path: databaseName === ':memory:' ? databaseName : join(DEFAULTS.dataDir, databaseName),
    }),
    baseUrl,
    clickHashSecret: read(env, 'CLICK_HASH_SECRET'),
  });
}

/** Loaded once at import time, so a bad configuration fails on startup. */
export const config: AppConfig = loadConfig();

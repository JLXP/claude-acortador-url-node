import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';

const PROD_OK = {
  NODE_ENV: 'production',
  PORT: '8080',
  DATABASE_NAME: 'prod.db',
  JWT_SECRET: 'production-secret-for-tests',
};

describe('loadConfig', () => {
  describe('defaults', () => {
    it('uses development defaults when no variables are set', () => {
      const config = loadConfig({});
      expect(config).toMatchObject({
        env: 'development',
        isProduction: false,
        port: 3000,
        database: { name: 'snap.db', path: 'data/snap.db' },
      });
      expect(config.jwtSecret).toHaveLength(43);
    });

    it('treats empty or blank variables as unset', () => {
      const config = loadConfig({ NODE_ENV: '', PORT: '  ', DATABASE_NAME: '' });
      expect(config.port).toBe(3000);
      expect(config.env).toBe('development');
      expect(config.database.name).toBe('snap.db');
    });

    it('returns a frozen object', () => {
      const config = loadConfig({});
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.database)).toBe(true);
    });
  });

  describe('overrides', () => {
    it('reads values from the environment', () => {
      expect(loadConfig(PROD_OK)).toEqual({
        env: 'production',
        isProduction: true,
        port: 8080,
        jwtSecret: 'production-secret-for-tests',
        database: { name: 'prod.db', path: 'data/prod.db' },
      });
    });

    it('reads CLICK_HASH_SECRET, leaving it undefined when unset', () => {
      expect(loadConfig({ CLICK_HASH_SECRET: 'click-secret' }).clickHashSecret).toBe('click-secret');
      expect(loadConfig({}).clickHashSecret).toBeUndefined();
      expect(loadConfig({ CLICK_HASH_SECRET: '  ' }).clickHashSecret).toBeUndefined();
    });

    it('supports an in-memory database', () => {
      expect(loadConfig({ DATABASE_NAME: ':memory:' }).database.path).toBe(':memory:');
    });
  });

  describe('production', () => {
    it('throws when a required variable is missing', () => {
      const { PORT: _omit, ...env } = PROD_OK;
      expect(() => loadConfig(env)).toThrow(ConfigError);
      expect(() => loadConfig(env)).toThrow('PORT is required in production');
    });

    it('reports every missing variable at once', () => {
      try {
        loadConfig({ NODE_ENV: 'production' });
        expect.unreachable('loadConfig should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(ConfigError);
        expect((err as ConfigError).problems).toEqual([
          'PORT is required in production',
          'DATABASE_NAME is required in production',
          'JWT_SECRET is required in production',
        ]);
      }
    });

    it('does not require those variables outside production', () => {
      expect(() => loadConfig({ NODE_ENV: 'development' })).not.toThrow();
      expect(() => loadConfig({ NODE_ENV: 'test' })).not.toThrow();
    });
  });

  describe('validation', () => {
    it.each(['abc', '-1', '70000', '3000.5'])('rejects invalid PORT "%s"', (port) => {
      expect(() => loadConfig({ PORT: port })).toThrow(/PORT must be an integer/);
    });

    it('rejects an unknown NODE_ENV', () => {
      expect(() => loadConfig({ NODE_ENV: 'staging' })).toThrow(/NODE_ENV must be one of/);
    });

    it('rejects a DATABASE_NAME that is a path', () => {
      expect(() => loadConfig({ DATABASE_NAME: '../etc/snap.db' })).toThrow(/must be a file name/);
    });
  });
});

describe('PUBLIC_BASE_URL', () => {
  it('is undefined when not set', () => {
    expect(loadConfig({}).baseUrl).toBeUndefined();
    expect(loadConfig({ PUBLIC_BASE_URL: '  ' }).baseUrl).toBeUndefined();
  });

  it.each([
    ['https://snap.link', 'https://snap.link'],
    ['https://snap.link/', 'https://snap.link'],
    ['https://Snap.Link:8443/s//', 'https://snap.link:8443/s'],
    ['http://localhost:3000', 'http://localhost:3000'],
  ])('normalises "%s" to "%s"', (input, expected) => {
    expect(loadConfig({ PUBLIC_BASE_URL: input }).baseUrl).toBe(expected);
  });

  it.each(['snap.link', '/relative', 'ftp://snap.link', 'https://snap.link/?x=1', 'https://snap.link/#a'])(
    'rejects invalid PUBLIC_BASE_URL "%s"',
    (value) => {
      expect(() => loadConfig({ PUBLIC_BASE_URL: value })).toThrow(/PUBLIC_BASE_URL must be an absolute http\(s\) URL/);
    },
  );

  it('is not required in production', () => {
    expect(loadConfig(PROD_OK).baseUrl).toBeUndefined();
  });
});

describe('exported config (import time)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('fails when the module is imported in production without required variables', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PORT', undefined);
    vi.stubEnv('DATABASE_NAME', undefined);
    vi.stubEnv('JWT_SECRET', undefined);
    vi.resetModules();

    await expect(import('../src/config.js')).rejects.toThrow(/PORT is required in production/);
  });

  it('exposes a typed config object built from process.env', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PORT', '4000');
    vi.stubEnv('DATABASE_NAME', 'snap-prod.db');
    vi.stubEnv('JWT_SECRET', 'production-secret-for-tests');
    vi.resetModules();

    const { config } = await import('../src/config.js');
    expect(config.port).toBe(4000);
    expect(config.isProduction).toBe(true);
    expect(config.database.name).toBe('snap-prod.db');
  });
});

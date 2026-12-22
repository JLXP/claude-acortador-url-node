import { describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../src/db/connection.js';
import { applySchema } from '../src/db/schema.js';
import { urlsRepository, type UrlsRepository } from '../src/modules/urls/urls.repository.js';
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  CODE_PATTERN,
  generateCode,
  urlsService,
  validateUrl,
} from '../src/modules/urls/urls.service.js';
import { BadRequestError } from '../src/shared/errors/bad-request.js';

describe('generateCode', () => {
  it('returns a base62 code of the default length', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateCode();
      expect(code).toHaveLength(CODE_LENGTH);
      expect(code).toMatch(CODE_PATTERN);
    }
  });

  it('honours a custom length', () => {
    expect(generateCode(12)).toHaveLength(12);
  });

  it('uses the whole alphabet (sanity check for randomness)', () => {
    const seen = new Set(Array.from({ length: 500 }, () => generateCode()).join(''));
    expect(seen.size).toBeGreaterThan(CODE_ALPHABET.length * 0.9);
  });
});

describe('validateUrl', () => {
  it('normalises valid http(s) URLs', () => {
    expect(validateUrl('https://Example.COM')).toBe('https://example.com/');
    expect(validateUrl('http://example.com/a?b=c')).toBe('http://example.com/a?b=c');
  });

  it('throws BadRequestError for invalid input', () => {
    expect(() => validateUrl(undefined)).toThrow(BadRequestError);
    expect(() => validateUrl('mailto:a@b.c')).toThrow(/http or https/);
  });
});

describe('urlsService.shorten', () => {
  function sqliteUniqueError(): Error {
    return Object.assign(new Error('UNIQUE constraint failed: urls.code'), {
      code: 'SQLITE_CONSTRAINT_UNIQUE',
    });
  }

  it('retries with a new code when the generated one is taken', () => {
    const repo = urlsRepository(openDatabase(':memory:'));
    repo.insert('TAKEN00', 'https://example.com/first');
    const codes = ['TAKEN00', 'TAKEN00', 'FREE000'];
    const service = urlsService(repo, () => codes.shift() ?? 'unused');

    const created = service.shorten('https://example.com/second');

    expect(created.code).toBe('FREE000');
    expect(repo.findByCode('TAKEN00')?.originalUrl).toBe('https://example.com/first');
  });

  it('gives up after repeated collisions', () => {
    const repo: UrlsRepository = {
      insert: vi.fn(() => {
        throw sqliteUniqueError();
      }),
      findByCode: vi.fn(),
      listAll: vi.fn(() => []),
    };
    const service = urlsService(repo, () => 'SAME000');

    expect(() => service.shorten('https://example.com/')).toThrow(/unique code after 5 attempts/);
    expect(repo.insert).toHaveBeenCalledTimes(5);
  });

  it('does not swallow other database errors', () => {
    const repo: UrlsRepository = {
      insert: vi.fn(() => {
        throw new Error('disk I/O error');
      }),
      findByCode: vi.fn(),
      listAll: vi.fn(() => []),
    };
    expect(() => urlsService(repo).shorten('https://example.com/')).toThrow('disk I/O error');
    expect(repo.insert).toHaveBeenCalledOnce();
  });

  it('does not query the database for malformed codes', () => {
    const repo: UrlsRepository = { insert: vi.fn(), findByCode: vi.fn(), listAll: vi.fn(() => []) };
    expect(urlsService(repo).resolve('../etc')).toBeUndefined();
    expect(repo.findByCode).not.toHaveBeenCalled();
  });
});

describe('schema', () => {
  it('creates the urls table on open and is safe to apply twice', () => {
    const db = openDatabase(':memory:');
    expect(() => applySchema(db)).not.toThrow();

    const columns = db.prepare('PRAGMA table_info(urls)').all() as { name: string }[];
    expect(columns.map((c) => c.name)).toEqual(['id', 'code', 'original_url', 'created_at']);

    const userColumns = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
    expect(userColumns.map((c) => c.name)).toEqual([
      'id',
      'email',
      'password_hash',
      'name',
      'created_at',
    ]);
    db.close();
  });

  it('enforces unique user emails', () => {
    const db = openDatabase(':memory:');
    const insert = db.prepare(
      'INSERT INTO users (email, password_hash, name) VALUES (?, ?, ?)',
    );
    insert.run('user@example.com', 'hash-1', 'User One');
    expect(() => insert.run('user@example.com', 'hash-2', 'User Two')).toThrow(/UNIQUE/);
    db.close();
  });

  it('enforces unique codes', () => {
    const db = openDatabase(':memory:');
    const insert = db.prepare('INSERT INTO urls (code, original_url) VALUES (?, ?)');
    insert.run('ABCDEFG', 'https://a.example/');
    expect(() => insert.run('ABCDEFG', 'https://b.example/')).toThrow(/UNIQUE/);
    db.close();
  });
});

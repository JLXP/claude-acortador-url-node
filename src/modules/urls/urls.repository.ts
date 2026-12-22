import type { DB } from '../../db/connection.js';

export interface ShortUrl {
  code: string;
  originalUrl: string;
  createdAt: string;
}

interface UrlRow {
  code: string;
  original_url: string;
  created_at: string;
}

function toShortUrl(row: UrlRow): ShortUrl {
  return { code: row.code, originalUrl: row.original_url, createdAt: row.created_at };
}

export interface UrlsRepository {
  /** Throws a SQLITE_CONSTRAINT_UNIQUE error if the code is taken. */
  insert(code: string, originalUrl: string, userId: number): ShortUrl;
  findByCode(code: string): ShortUrl | undefined;
  findOwnerIdByCode(code: string): number | null | undefined;
  deleteByCodeAndOwner(code: string, userId: number): boolean;
  /** Newest first. */
  listAll(): ShortUrl[];
}

export function urlsRepository(db: DB): UrlsRepository {
  const insertStmt = db.prepare<[string, string, number], UrlRow>(
    'INSERT INTO urls (code, original_url, user_id) VALUES (?, ?, ?) RETURNING code, original_url, created_at',
  );
  const findStmt = db.prepare<[string], UrlRow>(
    'SELECT code, original_url, created_at FROM urls WHERE code = ?',
  );
  const listStmt = db.prepare<[], UrlRow>(
    'SELECT code, original_url, created_at FROM urls ORDER BY id DESC',
  );
  const ownerStmt = db.prepare<[string], { user_id: number | null }>(
    'SELECT user_id FROM urls WHERE code = ?',
  );
  const deleteStmt = db.prepare<[string, number]>(
    'DELETE FROM urls WHERE code = ? AND user_id = ?',
  );

  return {
    insert(code, originalUrl, userId) {
      const row = insertStmt.get(code, originalUrl, userId);
      if (!row) throw new Error('INSERT ... RETURNING returned no row');
      return toShortUrl(row);
    },
    findByCode(code) {
      const row = findStmt.get(code);
      return row ? toShortUrl(row) : undefined;
    },
    findOwnerIdByCode(code) {
      return ownerStmt.get(code)?.user_id;
    },
    deleteByCodeAndOwner(code, userId) {
      return deleteStmt.run(code, userId).changes > 0;
    },
    listAll() {
      return listStmt.all().map(toShortUrl);
    },
  };
}

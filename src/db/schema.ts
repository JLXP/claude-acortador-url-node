import type { DB } from './connection.js';

/**
 * Idempotent schema: safe to run on every startup.
 * created_at is stored as an ISO-8601 UTC string with milliseconds.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT    NOT NULL UNIQUE,
    password_hash TEXT    NOT NULL,
    name          TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  CREATE TABLE IF NOT EXISTS urls (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    code         TEXT    NOT NULL UNIQUE,
    original_url TEXT    NOT NULL,
    created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    user_id      INTEGER REFERENCES users(id)
  );
`;

export function applySchema(db: DB): void {
  db.exec(SCHEMA);
  const columns = db.pragma('table_info(urls)') as { name: string }[];
  if (!columns.some((column) => column.name === 'user_id')) {
    db.exec('ALTER TABLE urls ADD COLUMN user_id INTEGER REFERENCES users(id)');
  }
}

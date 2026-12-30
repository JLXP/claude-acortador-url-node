import type { DB } from './connection.js';

/**
 * Idempotent schema: safe to run on every startup.
 * Timestamps are stored as ISO-8601 UTC strings with milliseconds
 * (same format as Date#toISOString), so they compare correctly as text.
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
    user_id      INTEGER REFERENCES users(id),
    expires_at   TEXT
  );

  -- One row per redirect. referrer holds only the hostname, ip_hash an
  -- HMAC of the visitor IP (never the IP itself).
  CREATE TABLE IF NOT EXISTS clicks (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    url_id     INTEGER NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
    clicked_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    referrer   TEXT,
    user_agent TEXT,
    ip_hash    TEXT
  );

  -- Serves every dashboard query: seek by URL, then range-scan by time.
  -- COUNT/SUM/MAX over clicked_at are answered from the index alone.
  CREATE INDEX IF NOT EXISTS idx_clicks_url_time ON clicks(url_id, clicked_at);
`;

export function applySchema(db: DB): void {
  db.exec(SCHEMA);
  const columns = db.pragma('table_info(urls)') as { name: string }[];
  if (!columns.some((column) => column.name === 'user_id')) {
    db.exec('ALTER TABLE urls ADD COLUMN user_id INTEGER REFERENCES users(id)');
  }
  if (!columns.some((column) => column.name === 'expires_at')) {
    db.exec('ALTER TABLE urls ADD COLUMN expires_at TEXT');
  }
  // After the migration above: older databases only get user_id there.
  db.exec('CREATE INDEX IF NOT EXISTS idx_urls_user_id ON urls(user_id)');
}

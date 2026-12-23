import type { DB } from '../../db/connection.js';
import type { ClickInfo } from './click-info.js';

export interface ClicksRepository {
  /** Records a click for the URL with this code. Returns false if the code does not exist. */
  record(code: string, info: ClickInfo): boolean;
}

export function clicksRepository(db: DB): ClicksRepository {
  // INSERT…SELECT resolves the code to url_id in the same statement.
  const insertStmt = db.prepare<[string | null, string | null, string | null, string]>(
    `INSERT INTO clicks (url_id, referrer, user_agent, ip_hash)
     SELECT id, ?, ?, ? FROM urls WHERE code = ?`,
  );

  return {
    record(code, info) {
      return insertStmt.run(info.referrer, info.userAgent, info.ipHash, code).changes > 0;
    },
  };
}

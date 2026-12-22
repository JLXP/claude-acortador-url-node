import type { DB } from '../../db/connection.js';

export interface User {
  id: number;
  email: string;
  name: string;
  createdAt: string;
}

export interface UserWithPassword extends User {
  passwordHash: string;
}

interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  name: string;
  created_at: string;
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    createdAt: row.created_at,
  };
}

function toUserWithPassword(row: UserRow): UserWithPassword {
  return { ...toUser(row), passwordHash: row.password_hash };
}

export interface AuthRepository {
  insert(email: string, passwordHash: string, name: string): User;
  findByEmail(email: string): UserWithPassword | undefined;
}

export function authRepository(db: DB): AuthRepository {
  const insertStmt = db.prepare<[string, string, string], UserRow>(
    'INSERT INTO users (email, password_hash, name) VALUES (?, ?, ?) RETURNING id, email, password_hash, name, created_at',
  );
  const findStmt = db.prepare<[string], UserRow>(
    'SELECT id, email, password_hash, name, created_at FROM users WHERE email = ?',
  );

  return {
    insert(email, passwordHash, name) {
      const row = insertStmt.get(email, passwordHash, name);
      if (!row) throw new Error('INSERT ... RETURNING returned no row');
      return toUser(row);
    },
    findByEmail(email) {
      const row = findStmt.get(email);
      return row ? toUserWithPassword(row) : undefined;
    },
  };
}

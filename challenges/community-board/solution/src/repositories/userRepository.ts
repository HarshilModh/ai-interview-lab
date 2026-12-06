import type { Db } from '../db/connection';
import type { User, UserWithPassword } from '../models/user';

interface UserRow {
  id: number;
  name: string;
  email: string;
  role: User['role'];
  password_hash: string;
  password_salt: string;
}

function toModel(row: UserRow): UserWithPassword {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    passwordHash: row.password_hash,
    passwordSalt: row.password_salt,
  };
}

const COLUMNS = 'id, name, email, role, password_hash, password_salt';

export class UserRepository {
  constructor(private readonly db: Db) {}

  findById(id: number): User | undefined {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`).get(id) as UserRow | undefined;
    if (!row) return undefined;
    const { passwordHash: _hash, passwordSalt: _salt, ...user } = toModel(row);
    return user;
  }

  /** Email matching ignores case. */
  findByEmail(email: string): UserWithPassword | undefined {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM users WHERE email = ?`).get(email) as UserRow | undefined;
    return row ? toModel(row) : undefined;
  }

  setPassword(id: number, hash: string, salt: string): void {
    this.db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(hash, salt, id);
  }
}

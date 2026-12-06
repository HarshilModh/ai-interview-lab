import type { Db } from '../db/connection';
import type { User } from '../models/user';

export class UserRepository {
  constructor(private readonly db: Db) {}

  findById(id: number): User | undefined {
    return this.db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(id) as User | undefined;
  }
}

import type { Db } from '../db/connection';
import type { Watchlist } from '../models/list';

interface ListRow {
  id: number;
  name: string;
  created_at: string;
}

function toModel(row: ListRow): Watchlist {
  return { id: row.id, name: row.name, createdAt: row.created_at };
}

export class ListRepository {
  constructor(private readonly db: Db) {}

  create(name: string): Watchlist {
    const createdAt = new Date().toISOString();
    const result = this.db.prepare('INSERT INTO lists (name, created_at) VALUES (?, ?)').run(name, createdAt);
    return { id: Number(result.lastInsertRowid), name, createdAt };
  }

  findById(id: number): Watchlist | undefined {
    const row = this.db.prepare('SELECT id, name, created_at FROM lists WHERE id = ?').get(id) as
      | ListRow
      | undefined;
    return row ? toModel(row) : undefined;
  }
}

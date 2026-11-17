import type { Db } from '../db/connection';
import type { ListItem } from '../models/list';

interface ItemRow {
  list_id: number;
  movie_id: number;
  watched: number;
  added_at: string;
}

function toModel(row: ItemRow): ListItem {
  return {
    listId: row.list_id,
    movieId: row.movie_id,
    watched: row.watched === 1,
    addedAt: row.added_at,
  };
}

export class ItemRepository {
  constructor(private readonly db: Db) {}

  findByList(listId: number): ListItem[] {
    const rows = this.db
      .prepare('SELECT list_id, movie_id, watched, added_at FROM list_items WHERE list_id = ? ORDER BY id')
      .all(listId) as ItemRow[];
    return rows.map(toModel);
  }

  find(listId: number, movieId: number): ListItem | undefined {
    const row = this.db
      .prepare('SELECT list_id, movie_id, watched, added_at FROM list_items WHERE list_id = ? AND movie_id = ?')
      .get(listId, movieId) as ItemRow | undefined;
    return row ? toModel(row) : undefined;
  }

  exists(listId: number, movieId: number): boolean {
    return this.find(listId, movieId) !== undefined;
  }

  add(listId: number, movieId: number): ListItem {
    const addedAt = new Date().toISOString();
    this.db
      .prepare('INSERT INTO list_items (list_id, movie_id, watched, added_at) VALUES (?, ?, 0, ?)')
      .run(listId, movieId, addedAt);
    return { listId, movieId, watched: false, addedAt };
  }

  setWatched(listId: number, movieId: number, watched: boolean): void {
    this.db
      .prepare('UPDATE list_items SET watched = ? WHERE list_id = ? AND movie_id = ?')
      .run(watched ? 1 : 0, listId, movieId);
  }

  remove(listId: number, movieId: number): void {
    this.db.prepare('DELETE FROM list_items WHERE list_id = ? AND movie_id = ?').run(listId, movieId);
  }
}

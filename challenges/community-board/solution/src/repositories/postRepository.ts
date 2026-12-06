import type { Db } from '../db/connection';
import type { Post } from '../models/post';

interface PostRow {
  id: number;
  author_id: number;
  body: string;
  hidden: number;
  created_at: string;
}

const COLUMNS = 'id, author_id, body, hidden, created_at';
const BOARD_ORDER = 'ORDER BY id DESC';

function toModel(row: PostRow): Post {
  return { id: row.id, authorId: row.author_id, body: row.body, hidden: row.hidden === 1, createdAt: row.created_at };
}

export class PostRepository {
  constructor(private readonly db: Db) {}

  findById(id: number): Post | undefined {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM posts WHERE id = ?`).get(id) as PostRow | undefined;
    return row ? toModel(row) : undefined;
  }

  /** Posts that are not hidden, newest first. */
  findVisible(): Post[] {
    const rows = this.db.prepare(`SELECT ${COLUMNS} FROM posts WHERE hidden = 0 ${BOARD_ORDER}`).all() as PostRow[];
    return rows.map(toModel);
  }

  /** Every post, hidden or not, newest first. */
  findAll(): Post[] {
    const rows = this.db.prepare(`SELECT ${COLUMNS} FROM posts ${BOARD_ORDER}`).all() as PostRow[];
    return rows.map(toModel);
  }

  create(authorId: number, body: string, createdAt: string): Post {
    const result = this.db
      .prepare('INSERT INTO posts (author_id, body, created_at) VALUES (?, ?, ?)')
      .run(authorId, body, createdAt);
    return this.findById(Number(result.lastInsertRowid))!;
  }

  setHidden(id: number, hidden: boolean): void {
    this.db.prepare('UPDATE posts SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id);
  }
}

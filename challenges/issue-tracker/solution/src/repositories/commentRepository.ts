import type { Db } from '../db/connection';
import type { Comment } from '../models/comment';

interface CommentRow {
  id: number;
  issue_id: number;
  author_id: number;
  body: string;
  created_at: string;
}

function toModel(row: CommentRow): Comment {
  return { id: row.id, issueId: row.issue_id, authorId: row.author_id, body: row.body, createdAt: row.created_at };
}

export class CommentRepository {
  constructor(private readonly db: Db) {}

  findById(id: number): Comment | undefined {
    const row = this.db
      .prepare('SELECT id, issue_id, author_id, body, created_at FROM comments WHERE id = ?')
      .get(id) as CommentRow | undefined;
    return row ? toModel(row) : undefined;
  }

  findByIssue(issueId: number): Comment[] {
    const rows = this.db
      .prepare('SELECT id, issue_id, author_id, body, created_at FROM comments WHERE issue_id = ? ORDER BY id')
      .all(issueId) as CommentRow[];
    return rows.map(toModel);
  }

  add(issueId: number, authorId: number, body: string): Comment {
    const createdAt = new Date().toISOString();
    const result = this.db
      .prepare('INSERT INTO comments (issue_id, author_id, body, created_at) VALUES (?, ?, ?, ?)')
      .run(issueId, authorId, body, createdAt);
    return { id: Number(result.lastInsertRowid), issueId, authorId, body, createdAt };
  }

  remove(id: number): void {
    this.db.prepare('DELETE FROM comments WHERE id = ?').run(id);
  }
}

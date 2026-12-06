import type { Db } from '../db/connection';
import type { Report } from '../models/post';

export class ReportRepository {
  constructor(private readonly db: Db) {}

  add(postId: number, reporterId: number, reason: string, createdAt: string): Report {
    const result = this.db
      .prepare('INSERT INTO reports (post_id, reporter_id, reason, created_at) VALUES (?, ?, ?, ?)')
      .run(postId, reporterId, reason, createdAt);
    return { id: Number(result.lastInsertRowid), postId, reporterId, reason, createdAt };
  }

  /** How many different people have reported the post. */
  countReporters(postId: number): number {
    const row = this.db
      .prepare('SELECT COUNT(DISTINCT reporter_id) AS n FROM reports WHERE post_id = ?')
      .get(postId) as { n: number };
    return row.n;
  }

  clear(postId: number): void {
    this.db.prepare('DELETE FROM reports WHERE post_id = ?').run(postId);
  }
}

import type { Db } from '../db/connection';
import type { ResetToken } from '../models/resetToken';

interface TokenRow {
  id: number;
  user_id: number;
  expires_at: number;
  used_at: string | null;
}

export class ResetTokenRepository {
  constructor(private readonly db: Db) {}

  findByHash(tokenHash: string): ResetToken | undefined {
    const row = this.db
      .prepare('SELECT id, user_id, expires_at, used_at FROM reset_tokens WHERE token_hash = ?')
      .get(tokenHash) as TokenRow | undefined;
    return row ? { id: row.id, userId: row.user_id, expiresAt: row.expires_at, usedAt: row.used_at } : undefined;
  }

  create(userId: number, tokenHash: string, expiresAt: number): void {
    this.db
      .prepare('INSERT INTO reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)')
      .run(userId, tokenHash, expiresAt);
  }

  markUsed(id: number, usedAt: string): void {
    this.db.prepare('UPDATE reset_tokens SET used_at = ? WHERE id = ?').run(usedAt, id);
  }

  /** Removes a user's links that have not been used yet. */
  deleteUnused(userId: number): void {
    this.db.prepare('DELETE FROM reset_tokens WHERE user_id = ? AND used_at IS NULL').run(userId);
  }
}

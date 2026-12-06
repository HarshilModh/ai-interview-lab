import type { Db } from '../db/connection';

/** Messages the service sends. A mail relay (not part of this service) delivers them. */
export class OutboxRepository {
  constructor(private readonly db: Db) {}

  add(toEmail: string, subject: string, body: string, sentAt: string): void {
    this.db
      .prepare('INSERT INTO outbox (to_email, subject, body, sent_at) VALUES (?, ?, ?, ?)')
      .run(toEmail, subject, body, sentAt);
  }
}

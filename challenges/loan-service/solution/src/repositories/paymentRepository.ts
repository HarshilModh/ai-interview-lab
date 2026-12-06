import type { Db } from '../db/connection';
import type { Payment } from '../models/loan';

interface PaymentRow {
  id: number;
  loan_id: number;
  amount_cents: number;
  paid_at: string;
}

export class PaymentRepository {
  constructor(private readonly db: Db) {}

  findByLoan(loanId: number): Payment[] {
    const rows = this.db
      .prepare('SELECT id, loan_id, amount_cents, paid_at FROM payments WHERE loan_id = ? ORDER BY id')
      .all(loanId) as PaymentRow[];
    return rows.map((r) => ({ id: r.id, loanId: r.loan_id, amountCents: r.amount_cents, paidAt: r.paid_at }));
  }

  add(loanId: number, amountCents: number, paidAt: string): Payment {
    const result = this.db
      .prepare('INSERT INTO payments (loan_id, amount_cents, paid_at) VALUES (?, ?, ?)')
      .run(loanId, amountCents, paidAt);
    return { id: Number(result.lastInsertRowid), loanId, amountCents, paidAt };
  }
}

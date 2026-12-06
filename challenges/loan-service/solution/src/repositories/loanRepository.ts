import type { Db } from '../db/connection';
import type { Loan, LoanStatus } from '../models/loan';

interface LoanRow {
  id: number;
  borrower_id: number;
  amount_cents: number;
  term_months: number;
  annual_rate_bps: number;
  status: LoanStatus;
  total_owed_cents: number;
  balance_cents: number;
  requested_at: string;
  funded_at: string | null;
  repaid_at: string | null;
}

export interface NewLoan {
  borrowerId: number;
  amountCents: number;
  termMonths: number;
  annualRateBps: number;
  totalOwedCents: number;
  requestedAt: string;
}

const COLUMNS =
  'id, borrower_id, amount_cents, term_months, annual_rate_bps, status, total_owed_cents, balance_cents, requested_at, funded_at, repaid_at';

function toModel(row: LoanRow): Loan {
  return {
    id: row.id,
    borrowerId: row.borrower_id,
    amountCents: row.amount_cents,
    termMonths: row.term_months,
    annualRateBps: row.annual_rate_bps,
    annualRatePercent: row.annual_rate_bps / 100,
    status: row.status,
    totalOwedCents: row.total_owed_cents,
    balanceCents: row.balance_cents,
    requestedAt: row.requested_at,
    fundedAt: row.funded_at,
    repaidAt: row.repaid_at,
  };
}

/** "status = ? OR status = ? ..." with one placeholder per status. */
function anyStatus(statuses: LoanStatus[]): string {
  return statuses.map(() => 'status = ?').join(' OR ');
}

export class LoanRepository {
  constructor(private readonly db: Db) {}

  findById(id: number): Loan | undefined {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM loans WHERE id = ?`).get(id) as LoanRow | undefined;
    return row ? toModel(row) : undefined;
  }

  /** A borrower's loans, newest first, optionally only those in the given statuses. */
  findByBorrower(borrowerId: number, statuses: LoanStatus[]): Loan[] {
    const filter = statuses.length ? ` AND (${anyStatus(statuses)})` : '';
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM loans WHERE borrower_id = ?${filter} ORDER BY id DESC`)
      .all(borrowerId, ...statuses) as LoanRow[];
    return rows.map(toModel);
  }

  /** Every loan, newest first, optionally only those in the given statuses. */
  findAll(statuses: LoanStatus[]): Loan[] {
    const filter = statuses.length ? ` WHERE ${anyStatus(statuses)}` : '';
    const rows = this.db.prepare(`SELECT ${COLUMNS} FROM loans${filter} ORDER BY id DESC`).all(...statuses) as LoanRow[];
    return rows.map(toModel);
  }

  create(loan: NewLoan): Loan {
    const result = this.db
      .prepare(
        `INSERT INTO loans (borrower_id, amount_cents, term_months, annual_rate_bps, status, total_owed_cents, balance_cents, requested_at)
         VALUES (?, ?, ?, ?, 'requested', ?, ?, ?)`,
      )
      .run(loan.borrowerId, loan.amountCents, loan.termMonths, loan.annualRateBps, loan.totalOwedCents, loan.totalOwedCents, loan.requestedAt);
    return this.findById(Number(result.lastInsertRowid))!;
  }

  markFunded(id: number, fundedAt: string): void {
    this.db.prepare("UPDATE loans SET status = 'funded', funded_at = ? WHERE id = ?").run(fundedAt, id);
  }

  setBalance(id: number, balanceCents: number, repaidAt: string | null): void {
    const status: LoanStatus = repaidAt ? 'repaid' : 'funded';
    this.db
      .prepare('UPDATE loans SET balance_cents = ?, status = ?, repaid_at = ? WHERE id = ?')
      .run(balanceCents, status, repaidAt, id);
  }
}

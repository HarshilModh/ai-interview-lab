import { type Clock, timestamp } from '../clock';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors';
import { type Installment, type Loan, type LoanStatus, isLoanStatus } from '../models/loan';
import type { User } from '../models/user';
import type { LoanRepository } from '../repositories/loanRepository';
import { wholeNumber } from '../utils/numbers';
import { buildSchedule, totalOwed } from './schedule';

export const MAX_AMOUNT_CENTS = 5_000_000;
export const MAX_TERM_MONTHS = 60;
export const MAX_RATE_BPS = 5_000;

export interface LoanRequest {
  amountCents?: unknown;
  termMonths?: unknown;
  annualRateBps?: unknown;
}

export class LoanService {
  constructor(
    private readonly loans: LoanRepository,
    private readonly clock: Clock,
  ) {}

  requestLoan(user: User, input: LoanRequest): Loan {
    if (user.role !== 'borrower') {
      throw new ForbiddenError('Only borrowers can request loans');
    }
    const amountCents = wholeNumber(input.amountCents);
    if (amountCents === undefined || amountCents < 1 || amountCents > MAX_AMOUNT_CENTS) {
      throw new BadRequestError(`amountCents must be a whole number of cents from 1 to ${MAX_AMOUNT_CENTS}`);
    }
    const termMonths = wholeNumber(input.termMonths);
    if (termMonths === undefined || termMonths < 1 || termMonths > MAX_TERM_MONTHS) {
      throw new BadRequestError(`termMonths must be a whole number of months from 1 to ${MAX_TERM_MONTHS}`);
    }
    const annualRateBps = wholeNumber(input.annualRateBps ?? 0);
    if (annualRateBps === undefined || annualRateBps < 0 || annualRateBps > MAX_RATE_BPS) {
      throw new BadRequestError(`annualRateBps must be a whole number from 0 to ${MAX_RATE_BPS}`);
    }
    const schedule = buildSchedule(amountCents, annualRateBps, termMonths);
    return this.loans.create({
      borrowerId: user.id,
      amountCents,
      termMonths,
      annualRateBps,
      totalOwedCents: totalOwed(schedule),
      requestedAt: timestamp(this.clock),
    });
  }

  /** Borrowers see their own loans; lenders see every loan. */
  listLoans(user: User, statusFilter: unknown): Loan[] {
    const statuses = parseStatuses(statusFilter);
    return user.role === 'lender' ? this.loans.findAll(statuses) : this.loans.findByBorrower(user.id, statuses);
  }

  getLoan(user: User, loanId: number): Loan {
    return this.requireVisible(user, loanId);
  }

  getSchedule(user: User, loanId: number): Installment[] {
    const loan = this.requireVisible(user, loanId);
    return buildSchedule(loan.amountCents, loan.annualRateBps, loan.termMonths);
  }

  fund(user: User, loanId: number): Loan {
    if (user.role !== 'lender') {
      throw new ForbiddenError('Only lenders can fund loans');
    }
    const loan = this.requireLoan(loanId);
    if (loan.status !== 'requested') {
      throw new ConflictError(`A ${loan.status} loan cannot be funded`);
    }
    this.loans.markFunded(loanId, timestamp(this.clock));
    return this.requireLoan(loanId);
  }

  requireLoan(loanId: number): Loan {
    const loan = this.loans.findById(loanId);
    if (!loan) throw new NotFoundError('Loan not found');
    return loan;
  }

  /** The loan, if the user may see it: its borrower or any lender. */
  requireVisible(user: User, loanId: number): Loan {
    const loan = this.requireLoan(loanId);
    if (user.role !== 'lender' && loan.borrowerId !== user.id) {
      throw new ForbiddenError('This is not your loan');
    }
    return loan;
  }
}

function parseStatuses(raw: unknown): LoanStatus[] {
  if (raw === undefined) return [];
  if (typeof raw !== 'string') throw new BadRequestError('status must be a comma-separated list');
  const statuses = raw.split(',').map((s) => s.trim());
  for (const s of statuses) {
    if (!isLoanStatus(s)) throw new BadRequestError(`Unknown status "${s}"`);
  }
  return statuses as LoanStatus[];
}

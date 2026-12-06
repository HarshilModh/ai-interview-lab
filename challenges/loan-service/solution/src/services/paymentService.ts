import { type Clock, timestamp } from '../clock';
import { BadRequestError, ConflictError, ForbiddenError } from '../errors';
import type { Loan, Payment } from '../models/loan';
import type { User } from '../models/user';
import type { LoanRepository } from '../repositories/loanRepository';
import type { PaymentRepository } from '../repositories/paymentRepository';
import { wholeNumber } from '../utils/numbers';
import type { LoanService } from './loanService';

export class PaymentService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly loanRepo: LoanRepository,
    private readonly loans: LoanService,
    private readonly clock: Clock,
  ) {}

  listPayments(user: User, loanId: number): Payment[] {
    this.loans.requireVisible(user, loanId);
    return this.payments.findByLoan(loanId);
  }

  /** Records a payment by the borrower and returns the loan with its new balance. */
  pay(user: User, loanId: number, rawAmount: unknown): Loan {
    const loan = this.loans.requireLoan(loanId);
    if (loan.borrowerId !== user.id) {
      throw new ForbiddenError('Only the borrower can pay this loan');
    }
    const amountCents = wholeNumber(rawAmount);
    if (amountCents === undefined || amountCents < 1) {
      throw new BadRequestError('amountCents must be a positive whole number of cents');
    }
    if (loan.status !== 'funded') {
      throw new ConflictError(`A ${loan.status} loan cannot be paid`);
    }
    if (amountCents > loan.balanceCents) {
      throw new BadRequestError(`The payment is more than the ${loan.balanceCents} cents still owed`);
    }
    const paidAt = timestamp(this.clock);
    const balance = loan.balanceCents - amountCents;
    this.payments.add(loanId, amountCents, paidAt);
    this.loanRepo.setBalance(loanId, balance, balance === 0 ? paidAt : null);
    return this.loans.requireLoan(loanId);
  }
}

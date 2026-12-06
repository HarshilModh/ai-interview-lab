export const LOAN_STATUSES = ['requested', 'funded', 'repaid'] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export interface Loan {
  id: number;
  borrowerId: number;
  amountCents: number;
  termMonths: number;
  annualRateBps: number;
  /** The yearly rate as a percentage, e.g. 7.5 for 750 basis points. */
  annualRatePercent: number;
  status: LoanStatus;
  /** Principal plus all interest, as the schedule adds up. */
  totalOwedCents: number;
  /** What is still owed. */
  balanceCents: number;
  requestedAt: string;
  fundedAt: string | null;
  repaidAt: string | null;
}

export interface Installment {
  number: number;
  amountCents: number;
  principalCents: number;
  interestCents: number;
}

export interface Payment {
  id: number;
  loanId: number;
  amountCents: number;
  paidAt: string;
}

export function isLoanStatus(value: unknown): value is LoanStatus {
  return typeof value === 'string' && (LOAN_STATUSES as readonly string[]).includes(value);
}

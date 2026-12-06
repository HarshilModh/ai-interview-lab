import type { Installment } from '../models/loan';

/**
 * The monthly repayment schedule for a fixed-rate loan (see the README).
 * Each installment is the same amount, rounded to the cent; interest for a
 * month is the remaining principal times the monthly rate, rounded to the cent.
 */
export function buildSchedule(amountCents: number, annualRateBps: number, termMonths: number): Installment[] {
  const monthlyRate = annualRateBps / 10000 / 12;
  const payment =
    monthlyRate === 0
      ? Math.round(amountCents / termMonths)
      : Math.round((amountCents * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -termMonths)));

  const installments: Installment[] = [];
  let remaining = amountCents;
  for (let number = 1; number <= termMonths; number++) {
    const interestCents = Math.round(remaining * monthlyRate);
    const principalCents = number === termMonths ? remaining : payment - interestCents;
    remaining -= principalCents;
    installments.push({ number, amountCents: principalCents + interestCents, principalCents, interestCents });
  }
  return installments;
}

export function totalOwed(schedule: Installment[]): number {
  return schedule.reduce((sum, i) => sum + i.amountCents, 0);
}

import { ANA, Api, makeApi, requestLoan } from './helpers';

interface Installment {
  number: number;
  amountCents: number;
  principalCents: number;
  interestCents: number;
}

describe('repayment schedule', () => {
  let api: Api;
  beforeEach(() => {
    api = makeApi();
  });

  const schedule = async (fields: object = {}): Promise<Installment[]> => {
    const id = await requestLoan(api, ANA, fields);
    return (await api.get(`/loans/${id}/schedule`, ANA)).body.installments;
  };

  it('a 12-month loan has 12 monthly installments, numbered from 1', async () => {
    const s = await schedule({ termMonths: 12 });
    expect(s.map((i) => i.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it('the schedule repays exactly the amount borrowed', async () => {
    const s = await schedule({ amountCents: 1_234_567, termMonths: 7, annualRateBps: 1_299 });
    expect(s.reduce((sum, i) => sum + i.principalCents, 0)).toBe(1_234_567);
  });

  it('every installment but the last is the same amount', async () => {
    const s = await schedule();
    expect(new Set(s.slice(0, -1).map((i) => i.amountCents)).size).toBe(1);
  });

  it('each installment is its principal plus its interest', async () => {
    const s = await schedule();
    for (const i of s) expect(i.amountCents).toBe(i.principalCents + i.interestCents);
  });

  it('a 0% loan is split into equal installments with no interest', async () => {
    const s = await schedule({ amountCents: 120_000, termMonths: 12, annualRateBps: 0 });
    expect(s.every((i) => i.amountCents === 10_000 && i.interestCents === 0)).toBe(true);
  });

  it('interest falls each month as the balance goes down', async () => {
    const s = await schedule();
    for (let k = 1; k < s.length; k++) expect(s[k].interestCents).toBeLessThan(s[k - 1].interestCents);
  });

  it('the total owed is the sum of the installments', async () => {
    const id = await requestLoan(api, ANA);
    const loan = (await api.get(`/loans/${id}`, ANA)).body;
    const s: Installment[] = (await api.get(`/loans/${id}/schedule`, ANA)).body.installments;
    expect(loan.totalOwedCents).toBe(s.reduce((sum, i) => sum + i.amountCents, 0));
  });
});

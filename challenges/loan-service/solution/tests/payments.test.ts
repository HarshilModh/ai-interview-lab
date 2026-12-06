import { ANA, Api, BO, makeApi, fundedLoan, requestLoan } from './helpers';

interface Installment {
  amountCents: number;
}

describe('payments', () => {
  let api: Api;
  beforeEach(() => {
    api = makeApi();
  });

  const loan = async (id: number) => (await api.get(`/loans/${id}`, ANA)).body;
  const pay = (id: number, amountCents: number, as = ANA) => api.post(`/loans/${id}/payments`, as, { amountCents });

  it('a payment returns the loan with its new balance', async () => {
    const id = await fundedLoan(api, ANA);
    const before = (await loan(id)).balanceCents;
    const res = await pay(id, 50_000);
    expect(res.status).toBe(200);
    expect(res.body.balanceCents).toBe(before - 50_000);
  });

  it('paying every installment repays the loan', async () => {
    const id = await fundedLoan(api, ANA);
    const installments: Installment[] = (await api.get(`/loans/${id}/schedule`, ANA)).body.installments;
    for (const i of installments) {
      api.clock.advance(30 * 24 * 60 * 60 * 1000);
      expect((await pay(id, i.amountCents)).status).toBe(200);
    }
    const after = await loan(id);
    expect(after).toMatchObject({ status: 'repaid', balanceCents: 0, repaidAt: new Date(api.clock.now()).toISOString() });
  });

  it('paying more than is owed is rejected with 400', async () => {
    const id = await fundedLoan(api, ANA);
    const res = await pay(id, (await loan(id)).balanceCents + 1);
    expect(res.status).toBe(400);
  });

  it('a negative payment is rejected with 400', async () => {
    const id = await fundedLoan(api, ANA);
    const before = (await loan(id)).balanceCents;
    const res = await pay(id, -5_000);
    expect(res.status).toBe(400);
    expect((await loan(id)).balanceCents).toBe(before);
  });

  it('paying a loan that is not funded yet is refused with 409', async () => {
    const id = await requestLoan(api, ANA);
    const res = await pay(id, 10_000);
    expect(res.status).toBe(409);
  });

  it('a repaid loan accepts no more payments', async () => {
    const id = await fundedLoan(api, ANA, { amountCents: 60_000, termMonths: 1, annualRateBps: 0 });
    expect((await pay(id, 60_000)).status).toBe(200);
    const res = await pay(id, 1);
    expect(res.status).toBe(409);
  });

  it('only the borrower can pay their loan', async () => {
    const id = await fundedLoan(api, ANA);
    const res = await pay(id, 10_000, BO);
    expect(res.status).toBe(403);
  });

  it('payments are listed in the order they were made', async () => {
    const id = await fundedLoan(api, ANA);
    await pay(id, 30_000);
    await pay(id, 20_000);
    const res = await api.get(`/loans/${id}/payments`, ANA);
    expect(res.body.items.map((p: { amountCents: number }) => p.amountCents)).toEqual([30_000, 20_000]);
  });
});

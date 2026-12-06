import { ANA, Api, BO, LOU, TEN_THOUSAND, fundedLoan, makeApi, requestLoan } from './helpers';

interface LoanBody {
  id: number;
  borrowerId: number;
  status: string;
}

const ids = (res: { body: { items: LoanBody[] } }) => res.body.items.map((l) => l.id);

describe('loans', () => {
  let api: Api;
  beforeEach(() => {
    api = makeApi();
  });

  it('a request without a user is rejected with 401', async () => {
    const res = await api.raw.get('/loans');
    expect(res.status).toBe(401);
  });

  it('requesting a loan responds with 201 and the loan', async () => {
    const res = await api.post('/loans', ANA, TEN_THOUSAND);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ borrowerId: ANA, amountCents: 1_000_000, termMonths: 12, status: 'requested', fundedAt: null });
    expect(res.body.totalOwedCents).toBeGreaterThan(1_000_000);
    expect(res.body.balanceCents).toBe(res.body.totalOwedCents);
  });

  it('a loan for 0 is rejected with 400', async () => {
    const res = await api.post('/loans', ANA, { ...TEN_THOUSAND, amountCents: 0 });
    expect(res.status).toBe(400);
  });

  it('an amount that is not a whole number of cents is rejected with 400', async () => {
    const res = await api.post('/loans', ANA, { ...TEN_THOUSAND, amountCents: 100.5 });
    expect(res.status).toBe(400);
  });

  it('a 60-month loan can be requested', async () => {
    const res = await api.post('/loans', ANA, { ...TEN_THOUSAND, termMonths: 60 });
    expect(res.status).toBe(201);
  });

  it('a term longer than 60 months is rejected with 400', async () => {
    const res = await api.post('/loans', ANA, { ...TEN_THOUSAND, termMonths: 61 });
    expect(res.status).toBe(400);
  });

  it('a lender cannot request a loan', async () => {
    const res = await api.post('/loans', LOU, TEN_THOUSAND);
    expect(res.status).toBe(403);
  });

  it('a loan shows its yearly rate as a percentage', async () => {
    const res = await api.post('/loans', ANA, { ...TEN_THOUSAND, annualRateBps: 750 });
    expect(res.body.annualRatePercent).toBe(7.5);
  });

  it('records when the loan was requested', async () => {
    const res = await api.post('/loans', ANA, TEN_THOUSAND);
    expect(res.body.requestedAt).toBe(new Date(api.clock.now()).toISOString());
  });

  it('my loans are listed newest first', async () => {
    const first = await requestLoan(api, ANA);
    const second = await requestLoan(api, ANA);
    const third = await requestLoan(api, ANA);
    expect(ids(await api.get('/loans', ANA))).toEqual([third, second, first]);
  });

  it('a borrower only sees their own loans', async () => {
    const mine = await requestLoan(api, ANA);
    await requestLoan(api, BO);
    expect(ids(await api.get('/loans', ANA))).toEqual([mine]);
  });

  it('a lender sees every borrower\'s loans', async () => {
    const a = await requestLoan(api, ANA);
    const b = await requestLoan(api, BO);
    expect(ids(await api.get('/loans', LOU)).sort()).toEqual([a, b].sort());
  });

  it('filters my loans by status', async () => {
    const waiting = await requestLoan(api, ANA);
    await fundedLoan(api, ANA);
    expect(ids(await api.get('/loans?status=requested', ANA))).toEqual([waiting]);
  });

  it('filtering by several statuses shows only my loans', async () => {
    const a1 = await requestLoan(api, ANA);
    const a2 = await fundedLoan(api, ANA);
    await fundedLoan(api, BO);
    const res = await api.get('/loans?status=requested,funded', ANA);
    expect(ids(res).sort()).toEqual([a1, a2].sort());
  });

  it('an unknown status filter is rejected with 400', async () => {
    const res = await api.get('/loans?status=late', ANA);
    expect(res.status).toBe(400);
  });

  it('another borrower cannot view my loan', async () => {
    const id = await requestLoan(api, ANA);
    const res = await api.get(`/loans/${id}`, BO);
    expect(res.status).toBe(403);
  });

  it('a loan that does not exist returns 404', async () => {
    const res = await api.get('/loans/999', ANA);
    expect(res.status).toBe(404);
  });

  it('a non-numeric loan id is rejected with 400', async () => {
    const res = await api.get('/loans/abc', ANA);
    expect(res.status).toBe(400);
  });
});

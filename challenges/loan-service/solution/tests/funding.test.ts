import { ANA, Api, BO, LOU, makeApi, requestLoan } from './helpers';

describe('funding', () => {
  let api: Api;
  let id: number;
  beforeEach(async () => {
    api = makeApi();
    id = await requestLoan(api, ANA);
  });

  it('a lender funds a requested loan', async () => {
    const res = await api.post(`/loans/${id}/fund`, LOU);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('funded');
  });

  it('funding records when the loan was funded', async () => {
    api.clock.advance(3 * 24 * 60 * 60 * 1000);
    await api.post(`/loans/${id}/fund`, LOU);
    const loan = (await api.get(`/loans/${id}`, ANA)).body;
    expect(loan.fundedAt).toBe(new Date(api.clock.now()).toISOString());
  });

  it('a borrower cannot fund a loan', async () => {
    const res = await api.post(`/loans/${id}/fund`, BO);
    expect(res.status).toBe(403);
  });

  it('a loan cannot be funded twice', async () => {
    await api.post(`/loans/${id}/fund`, LOU);
    const res = await api.post(`/loans/${id}/fund`, LOU);
    expect(res.status).toBe(409);
  });

  it('funding a loan that does not exist returns 404', async () => {
    const res = await api.post('/loans/999/fund', LOU);
    expect(res.status).toBe(404);
  });
});

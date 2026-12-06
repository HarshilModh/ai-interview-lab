import { Api, BEN, CLEO, WEBSITE, fileIssue, makeApi } from './helpers';

describe('issue status', () => {
  let api: Api;
  let id: number;
  beforeEach(async () => {
    api = makeApi();
    id = await fileIssue(api, BEN, WEBSITE);
  });

  const move = (status: string) => api.patch(`/issues/${id}/status`, CLEO, { status });
  const current = async () => (await api.get(`/issues/${id}`, BEN)).body.status;

  it('a new issue is open', async () => {
    expect(await current()).toBe('open');
  });

  it('changing the status returns the issue with its new status', async () => {
    const res = await move('in_progress');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, status: 'in_progress' });
  });

  it('an issue moves from open to in progress to closed', async () => {
    expect((await move('in_progress')).status).toBe(200);
    expect((await move('closed')).status).toBe(200);
    expect(await current()).toBe('closed');
  });

  it('an open issue can be closed directly', async () => {
    expect((await move('closed')).status).toBe(200);
    expect(await current()).toBe('closed');
  });

  it('a closed issue can be reopened', async () => {
    await move('closed');
    expect((await move('open')).status).toBe(200);
    expect(await current()).toBe('open');
  });

  it('a closed issue must be reopened before work starts again', async () => {
    await move('closed');
    const res = await move('in_progress');
    expect(res.status).toBe(409);
    expect(await current()).toBe('closed');
  });

  it('setting an unknown status is rejected with 400', async () => {
    const res = await move('done');
    expect(res.status).toBe(400);
  });
});

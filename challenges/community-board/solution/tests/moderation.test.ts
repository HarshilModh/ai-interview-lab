import { Api, MIA, NOOR, OLI, PAT, QUINN, makeApi, report, writePost } from './helpers';

describe('moderation', () => {
  let api: Api;
  let post: number;
  beforeEach(async () => {
    api = makeApi();
    post = await writePost(api, MIA);
  });

  const boardIds = async (as: number) => (await api.get('/posts', as)).body.items.map((p: { id: number }) => p.id);
  const hideByReports = async () => {
    for (const who of [NOOR, OLI, QUINN]) expect((await report(api, who, post)).status).toBe(201);
  };

  it('reporting a post responds with 201', async () => {
    const res = await report(api, NOOR, post, 'Selling something');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ postId: post, reporterId: NOOR, reason: 'Selling something' });
  });

  it('a report needs a reason', async () => {
    const res = await api.post(`/posts/${post}/reports`, NOOR, { reason: ' ' });
    expect(res.status).toBe(400);
  });

  it('nobody can report their own post', async () => {
    const res = await report(api, MIA, post);
    expect(res.status).toBe(400);
  });

  it('reporting a post that does not exist returns 404', async () => {
    const res = await report(api, NOOR, 999);
    expect(res.status).toBe(404);
  });

  it('a post reported by three different people can no longer be opened by members', async () => {
    await hideByReports();
    const res = await api.get(`/posts/${post}`, NOOR);
    expect(res.status).toBe(404);
  });

  it('two reports are not enough to hide a post', async () => {
    await report(api, NOOR, post);
    await report(api, OLI, post);
    expect((await api.get(`/posts/${post}`, QUINN)).status).toBe(200);
  });

  it('the same person reporting a post twice does not count twice', async () => {
    await report(api, NOOR, post, 'spam');
    await report(api, NOOR, post, 'still spam');
    await report(api, OLI, post);
    expect((await api.get(`/posts/${post}`, QUINN)).status).toBe(200);
  });

  it('hidden posts are left off the board for members', async () => {
    const other = await writePost(api, NOOR, 'Garden tools to lend');
    await hideByReports();
    expect(await boardIds(QUINN)).toEqual([other]);
  });

  it('moderators still see hidden posts, marked as hidden', async () => {
    await hideByReports();
    const res = await api.get('/posts', PAT);
    expect(res.body.items).toEqual([expect.objectContaining({ id: post, hidden: true })]);
  });

  it('a member cannot unhide a post', async () => {
    await hideByReports();
    const res = await api.post(`/posts/${post}/unhide`, NOOR);
    expect(res.status).toBe(403);
    expect((await api.get(`/posts/${post}`, NOOR)).status).toBe(404);
  });

  it('a moderator can unhide a post, which puts it back on the board', async () => {
    await hideByReports();
    const res = await api.post(`/posts/${post}/unhide`, PAT);
    expect(res.status).toBe(200);
    expect(res.body.hidden).toBe(false);
    expect((await api.get(`/posts/${post}`, NOOR)).status).toBe(200);
  });
});

import { Api, MIA, NOOR, makeApi, writePost } from './helpers';

describe('posts', () => {
  let api: Api;
  beforeEach(() => {
    api = makeApi();
  });

  it('writing a post responds with 201 and the post', async () => {
    const res = await api.post('/posts', MIA, { body: '  Book swap on Saturday ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ authorId: MIA, body: 'Book swap on Saturday', hidden: false });
  });

  it('a blank post is rejected with 400', async () => {
    const res = await api.post('/posts', MIA, { body: '   ' });
    expect(res.status).toBe(400);
  });

  it('the board shows the newest posts first', async () => {
    const first = await writePost(api, MIA, 'first');
    const second = await writePost(api, NOOR, 'second');
    const third = await writePost(api, MIA, 'third');
    const res = await api.get('/posts', NOOR);
    expect(res.body.items.map((p: { id: number }) => p.id)).toEqual([third, second, first]);
  });

  it('a post can be opened by id', async () => {
    const id = await writePost(api, MIA, 'Found keys');
    const res = await api.get(`/posts/${id}`, NOOR);
    expect(res.status).toBe(200);
    expect(res.body.body).toBe('Found keys');
  });

  it('a post that does not exist returns 404', async () => {
    const res = await api.get('/posts/999', MIA);
    expect(res.status).toBe(404);
  });
});

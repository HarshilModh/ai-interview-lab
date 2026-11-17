import { Api, addMovies, createList, makeApi } from './helpers';

describe('lists', () => {
  let api: Api;
  beforeEach(() => {
    api = makeApi();
  });

  it('creating a list responds with 201 Created', async () => {
    const res = await api.post('/lists').send({ name: 'Weekend' });
    expect(res.status).toBe(201);
  });

  it('creating a list returns its id and name', async () => {
    const res = await api.post('/lists').send({ name: '  Weekend  ' });
    expect(res.body).toMatchObject({ id: expect.any(Number), name: 'Weekend' });
    expect(typeof res.body.createdAt).toBe('string');
  });

  it('creating a list without a name is rejected with 400', async () => {
    const res = await api.post('/lists').send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/name/);
  });

  it('fetching a list returns its items in the order they were added', async () => {
    const listId = await createList(api);
    await addMovies(api, listId, [8, 2]);
    const res = await api.get(`/lists/${listId}`);
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { movieId: number }) => i.movieId)).toEqual([8, 2]);
  });

  it('fetching a list that does not exist returns 404', async () => {
    const res = await api.get('/lists/999');
    expect(res.status).toBe(404);
  });

  it('a non-numeric list id is rejected with 400', async () => {
    const res = await api.get('/lists/abc');
    expect(res.status).toBe(400);
  });
});

import { Api, addMovies, createList, makeApi } from './helpers';

describe('list items', () => {
  let api: Api;
  let listId: number;
  beforeEach(async () => {
    api = makeApi();
    await createList(api, 'Spare'); // so the list under test does not have id 1
    listId = await createList(api);
  });

  const movieIdsOn = async (id: number): Promise<number[]> =>
    (await api.get(`/lists/${id}`)).body.items.map((i: { movieId: number }) => i.movieId);

  it('adding a movie returns 201 and the new item', async () => {
    const res = await api.post(`/lists/${listId}/items`).send({ movieId: 5 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ listId, movieId: 5, watched: false });
  });

  it('adding a movie to a list that does not exist returns 404', async () => {
    const res = await api.post('/lists/999/items').send({ movieId: 5 });
    expect(res.status).toBe(404);
  });

  it('adding a movie that does not exist returns 404', async () => {
    const res = await api.post(`/lists/${listId}/items`).send({ movieId: 9999 });
    expect(res.status).toBe(404);
  });

  it('adding the same movie twice returns 409 and keeps one copy', async () => {
    await api.post(`/lists/${listId}/items`).send({ movieId: 5 });
    const res = await api.post(`/lists/${listId}/items`).send({ movieId: 5 });
    expect(res.status).toBe(409);
    expect(await movieIdsOn(listId)).toEqual([5]);
  });

  it('adding without a movieId is rejected with 400', async () => {
    const res = await api.post(`/lists/${listId}/items`).send({});
    expect(res.status).toBe(400);
  });

  it('the same movie can be on two different lists', async () => {
    const other = await createList(api, 'Other');
    await addMovies(api, listId, [5]);
    const res = await api.post(`/lists/${other}/items`).send({ movieId: 5 });
    expect(res.status).toBe(201);
  });

  it('removing a movie responds with 204', async () => {
    await addMovies(api, listId, [5]);
    const res = await api.delete(`/lists/${listId}/items/5`);
    expect(res.status).toBe(204);
  });

  it('a removed movie no longer appears on the list', async () => {
    await addMovies(api, listId, [5, 7]);
    await api.delete(`/lists/${listId}/items/5`);
    expect(await movieIdsOn(listId)).toEqual([7]);
  });

  it('removing a movie that is not on the list returns 404', async () => {
    const res = await api.delete(`/lists/${listId}/items/5`);
    expect(res.status).toBe(404);
  });

  it('marking a movie as watched is saved', async () => {
    await addMovies(api, listId, [5]);
    const res = await api.patch(`/lists/${listId}/items/5`).send({ watched: true });
    expect(res.status).toBe(200);
    expect(res.body.watched).toBe(true);
    const list = await api.get(`/lists/${listId}`);
    expect(list.body.items[0].watched).toBe(true);
  });

  it('marking watched on a movie that is not on the list returns 404', async () => {
    const res = await api.patch(`/lists/${listId}/items/5`).send({ watched: true });
    expect(res.status).toBe(404);
  });

  it('watched must be a boolean', async () => {
    await addMovies(api, listId, [5]);
    const res = await api.patch(`/lists/${listId}/items/5`).send({ watched: 'yes' });
    expect(res.status).toBe(400);
  });
});

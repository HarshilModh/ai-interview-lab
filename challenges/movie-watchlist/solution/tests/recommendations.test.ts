import { Api, addMovies, createList, makeApi } from './helpers';

interface Rec {
  id: number;
  genre: string;
  rating: number;
}

describe('recommendations', () => {
  let api: Api;
  let listId: number;
  beforeEach(async () => {
    api = makeApi();
    listId = await createList(api);
  });

  const recs = async (query = ''): Promise<Rec[]> =>
    (await api.get(`/lists/${listId}/recommendations${query}`)).body.items;

  it('never recommends a movie that is already on the list', async () => {
    await addMovies(api, listId, [2, 6]); // two sci-fi movies
    const ids = (await recs('?limit=50')).map((m) => m.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).not.toContain(2);
    expect(ids).not.toContain(6);
  });

  it('only recommends genres that are on the list', async () => {
    await addMovies(api, listId, [2, 16]); // sci-fi and thriller
    const genres = new Set((await recs('?limit=50')).map((m) => m.genre));
    expect([...genres].every((g) => g === 'sci-fi' || g === 'thriller')).toBe(true);
  });

  it('orders recommendations by rating, best first', async () => {
    await addMovies(api, listId, [1, 3, 12]); // three dramas
    const ratings = (await recs('?limit=50')).map((m) => m.rating);
    expect(ratings.length).toBeGreaterThan(1);
    expect(ratings).toEqual([...ratings].sort((a, b) => b - a));
  });

  it('returns at most the requested number of recommendations', async () => {
    await addMovies(api, listId, [2]); // one sci-fi movie leaves five sci-fi candidates
    expect((await recs('?limit=2')).length).toBeLessThanOrEqual(2);
    expect((await recs()).length).toBeLessThanOrEqual(5);
  });

  it('an empty list has no recommendations', async () => {
    expect(await recs()).toEqual([]);
  });

  it('recommendations for a list that does not exist return 404', async () => {
    const res = await api.get('/lists/999/recommendations');
    expect(res.status).toBe(404);
  });

  it('limit must be a positive integer', async () => {
    const res = await api.get(`/lists/${listId}/recommendations?limit=0`);
    expect(res.status).toBe(400);
  });
});

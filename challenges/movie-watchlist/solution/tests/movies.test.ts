import { SEEDED_MOVIE_COUNT } from '../src/db/seed';
import { Api, makeApi } from './helpers';

describe('movies', () => {
  let api: Api;
  beforeEach(() => {
    api = makeApi();
  });

  const ids = (body: { items: { id: number }[] }) => body.items.map((m) => m.id);

  it('the first page holds the first ten movies by default', async () => {
    const res = await api.get('/movies');
    expect(res.status).toBe(200);
    expect(ids(res.body)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(res.body).toMatchObject({ page: 1, pageSize: 10 });
  });

  it('the second page continues where the first page ended', async () => {
    const first = await api.get('/movies?page=1&pageSize=5');
    const second = await api.get('/movies?page=2&pageSize=5');
    expect(ids(first.body)).toEqual([1, 2, 3, 4, 5]);
    expect(ids(second.body)).toEqual([6, 7, 8, 9, 10]);
  });

  it('reports the total number of movies', async () => {
    const res = await api.get('/movies?pageSize=3');
    expect(res.body.total).toBe(SEEDED_MOVIE_COUNT);
    expect(res.body.items).toHaveLength(3);
  });

  it('a page past the end is empty', async () => {
    const res = await api.get('/movies?page=100');
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
  });

  it('filters by genre', async () => {
    const res = await api.get('/movies?genre=thriller&pageSize=50');
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(res.body.items.every((m: { genre: string }) => m.genre === 'thriller')).toBe(true);
    expect(res.body.total).toBe(res.body.items.length);
  });

  it('page must be a positive integer', async () => {
    const res = await api.get('/movies?page=0');
    expect(res.status).toBe(400);
  });

  it('caps the page size at 50', async () => {
    const res = await api.get('/movies?pageSize=500');
    expect(res.body.pageSize).toBe(50);
  });

  it('fetches one movie by id', async () => {
    const res = await api.get('/movies/8');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 8, title: 'The Cartographer', genre: 'drama' });
  });

  it('a movie that does not exist returns 404', async () => {
    const res = await api.get('/movies/9999');
    expect(res.status).toBe(404);
  });
});

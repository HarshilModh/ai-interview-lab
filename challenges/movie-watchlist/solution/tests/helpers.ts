import request from 'supertest';
import { createApp } from '../src/app';
import { createDb } from '../src/db/connection';

/** A fresh app with its own in-memory database and the seeded catalogue. */
export function makeApi() {
  return request(createApp(createDb()));
}

export type Api = ReturnType<typeof makeApi>;

export async function createList(api: Api, name = 'Weekend'): Promise<number> {
  const res = await api.post('/lists').send({ name });
  return res.body.id;
}

export async function addMovies(api: Api, listId: number, movieIds: number[]): Promise<void> {
  for (const movieId of movieIds) {
    await api.post(`/lists/${listId}/items`).send({ movieId });
  }
}

import Database from 'better-sqlite3';
import { SCHEMA } from './schema';
import { seedMovies } from './seed';

export type Db = Database.Database;

/** A fresh in-memory database with the schema and the movie catalogue. */
export function createDb(): Db {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  seedMovies(db);
  return db;
}

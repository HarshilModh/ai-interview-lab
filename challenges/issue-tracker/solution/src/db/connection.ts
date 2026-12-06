import Database from 'better-sqlite3';
import { SCHEMA } from './schema';
import { seed } from './seed';

export type Db = Database.Database;

/** A fresh in-memory database with the schema, users and projects. */
export function createDb(): Db {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  seed(db);
  return db;
}

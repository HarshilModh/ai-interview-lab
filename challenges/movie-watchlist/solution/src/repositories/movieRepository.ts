import type { Db } from '../db/connection';
import type { Movie } from '../models/movie';

export interface MovieQuery {
  genre?: string;
  limit: number;
  offset: number;
}

export class MovieRepository {
  constructor(private readonly db: Db) {}

  findById(id: number): Movie | undefined {
    return this.db.prepare('SELECT id, title, genre, year, rating FROM movies WHERE id = ?').get(id) as
      | Movie
      | undefined;
  }

  find({ genre, limit, offset }: MovieQuery): Movie[] {
    if (genre) {
      return this.db
        .prepare('SELECT id, title, genre, year, rating FROM movies WHERE genre = ? ORDER BY id LIMIT ? OFFSET ?')
        .all(genre, limit, offset) as Movie[];
    }
    return this.db
      .prepare('SELECT id, title, genre, year, rating FROM movies ORDER BY id LIMIT ? OFFSET ?')
      .all(limit, offset) as Movie[];
  }

  count(genre?: string): number {
    const row = genre
      ? this.db.prepare('SELECT COUNT(*) AS n FROM movies WHERE genre = ?').get(genre)
      : this.db.prepare('SELECT COUNT(*) AS n FROM movies').get();
    return (row as { n: number }).n;
  }

  findByGenres(genres: string[]): Movie[] {
    if (genres.length === 0) return [];
    const marks = genres.map(() => '?').join(', ');
    return this.db
      .prepare(`SELECT id, title, genre, year, rating FROM movies WHERE genre IN (${marks})`)
      .all(...genres) as Movie[];
  }
}

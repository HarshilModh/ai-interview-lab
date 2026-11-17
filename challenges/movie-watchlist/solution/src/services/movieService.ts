import { NotFoundError } from '../errors';
import type { Movie } from '../models/movie';
import type { MovieRepository } from '../repositories/movieRepository';
import { PageRequest, toOffset } from '../utils/pagination';

export interface MoviePage {
  items: Movie[];
  total: number;
  page: number;
  pageSize: number;
}

export class MovieService {
  constructor(private readonly movies: MovieRepository) {}

  getMovie(id: number): Movie {
    const movie = this.movies.findById(id);
    if (!movie) throw new NotFoundError('Movie not found');
    return movie;
  }

  browse(request: PageRequest, genre?: string): MoviePage {
    const items = this.movies.find({ genre, limit: request.pageSize, offset: toOffset(request) });
    return { items, total: this.movies.count(genre), page: request.page, pageSize: request.pageSize };
  }
}

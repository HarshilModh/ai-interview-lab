import { NotFoundError } from '../errors';
import type { Movie } from '../models/movie';
import type { ItemRepository } from '../repositories/itemRepository';
import type { ListRepository } from '../repositories/listRepository';
import type { MovieRepository } from '../repositories/movieRepository';

export const DEFAULT_RECOMMENDATION_LIMIT = 5;

export class RecommendationService {
  constructor(
    private readonly lists: ListRepository,
    private readonly items: ItemRepository,
    private readonly movies: MovieRepository,
  ) {}

  /**
   * Movies in the same genres as the list's movies, best rated first.
   * A movie that is already on the list is never recommended.
   */
  recommend(listId: number, limit = DEFAULT_RECOMMENDATION_LIMIT): Movie[] {
    if (!this.lists.findById(listId)) throw new NotFoundError('List not found');

    const onList = new Set(this.items.findByList(listId).map((item) => item.movieId));
    const genres = new Set<string>();
    for (const movieId of onList) {
      const movie = this.movies.findById(movieId);
      if (movie) genres.add(movie.genre);
    }

    return this.movies
      .findByGenres([...genres])
      .filter((movie) => !onList.has(movie.id))
      .sort((a, b) => b.rating - a.rating || a.id - b.id)
      .slice(0, limit);
  }
}

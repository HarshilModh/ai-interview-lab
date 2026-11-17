import { BadRequestError, ConflictError, NotFoundError } from '../errors';
import type { ListItem, Watchlist, WatchlistWithItems } from '../models/list';
import type { ItemRepository } from '../repositories/itemRepository';
import type { ListRepository } from '../repositories/listRepository';
import type { MovieRepository } from '../repositories/movieRepository';

export class ListService {
  constructor(
    private readonly lists: ListRepository,
    private readonly items: ItemRepository,
    private readonly movies: MovieRepository,
  ) {}

  createList(name: unknown): Watchlist {
    if (typeof name !== 'string' || name.trim() === '') {
      throw new BadRequestError('name is required');
    }
    return this.lists.create(name.trim());
  }

  getList(listId: number): WatchlistWithItems {
    const list = this.requireList(listId);
    return { ...list, items: this.items.findByList(listId) };
  }

  addItem(listId: number, movieId: number): ListItem {
    this.requireList(listId);

    const movie = this.movies.findById(movieId);
    if (!movie) {
      throw new NotFoundError('Movie not found');
    }

    if (this.items.exists(listId, movieId)) {
      throw new ConflictError('Movie is already on this list');
    }

    return this.items.add(listId, movieId);
  }

  markWatched(listId: number, movieId: number, watched: unknown): ListItem {
    if (typeof watched !== 'boolean') {
      throw new BadRequestError('watched must be true or false');
    }
    this.requireItem(listId, movieId);
    this.items.setWatched(listId, movieId, watched);
    return this.requireItem(listId, movieId);
  }

  removeItem(listId: number, movieId: number): void {
    this.requireItem(listId, movieId);
    this.items.remove(listId, movieId);
  }

  private requireList(listId: number): Watchlist {
    const list = this.lists.findById(listId);
    if (!list) throw new NotFoundError('List not found');
    return list;
  }

  private requireItem(listId: number, movieId: number): ListItem {
    const item = this.items.find(listId, movieId);
    if (!item) throw new NotFoundError('Movie is not on this list');
    return item;
  }
}

export interface Watchlist {
  id: number;
  name: string;
  createdAt: string;
}

export interface ListItem {
  listId: number;
  movieId: number;
  watched: boolean;
  addedAt: string;
}

export interface WatchlistWithItems extends Watchlist {
  items: ListItem[];
}

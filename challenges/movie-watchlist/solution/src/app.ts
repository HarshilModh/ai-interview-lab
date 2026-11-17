import express from 'express';
import type { Db } from './db/connection';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { ItemRepository } from './repositories/itemRepository';
import { ListRepository } from './repositories/listRepository';
import { MovieRepository } from './repositories/movieRepository';
import { listRoutes } from './routes/lists';
import { movieRoutes } from './routes/movies';
import { ListService } from './services/listService';
import { MovieService } from './services/movieService';
import { RecommendationService } from './services/recommendationService';

export function createApp(db: Db): express.Express {
  const movieRepo = new MovieRepository(db);
  const listRepo = new ListRepository(db);
  const itemRepo = new ItemRepository(db);

  const movieService = new MovieService(movieRepo);
  const listService = new ListService(listRepo, itemRepo, movieRepo);
  const recommendationService = new RecommendationService(listRepo, itemRepo, movieRepo);

  const app = express();
  app.use(express.json());
  app.use('/movies', movieRoutes(movieService));
  app.use('/lists', listRoutes(listService, recommendationService));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

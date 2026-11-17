import { Router } from 'express';
import type { MovieService } from '../services/movieService';
import { parseId } from '../utils/ids';
import { parsePageRequest } from '../utils/pagination';

export function movieRoutes(movies: MovieService): Router {
  const router = Router();

  router.get('/', (req, res) => {
    const request = parsePageRequest(req.query);
    const genre = typeof req.query.genre === 'string' && req.query.genre !== '' ? req.query.genre : undefined;
    res.json(movies.browse(request, genre));
  });

  router.get('/:id', (req, res) => {
    res.json(movies.getMovie(parseId(req.params.id, 'id')));
  });

  return router;
}

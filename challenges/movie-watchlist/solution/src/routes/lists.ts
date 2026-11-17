import { Router } from 'express';
import { BadRequestError } from '../errors';
import type { ListService } from '../services/listService';
import { DEFAULT_RECOMMENDATION_LIMIT, RecommendationService } from '../services/recommendationService';
import { parseId } from '../utils/ids';

export function listRoutes(lists: ListService, recommendations: RecommendationService): Router {
  const router = Router();

  router.post('/', (req, res) => {
    const list = lists.createList(req.body?.name);
    res.status(201).json(list);
  });

  router.get('/:id', (req, res) => {
    res.json(lists.getList(parseId(req.params.id, 'id')));
  });

  router.post('/:id/items', (req, res) => {
    const listId = parseId(req.params.id, 'id');
    const movieId = parseId(req.body?.movieId, 'movieId');
    res.status(201).json(lists.addItem(listId, movieId));
  });

  router.patch('/:id/items/:movieId', (req, res) => {
    const listId = parseId(req.params.id, 'id');
    const movieId = parseId(req.params.movieId, 'movieId');
    res.json(lists.markWatched(listId, movieId, req.body?.watched));
  });

  router.delete('/:id/items/:movieId', (req, res) => {
    const listId = parseId(req.params.id, 'id');
    const movieId = parseId(req.params.movieId, 'movieId');
    lists.removeItem(listId, movieId);
    res.status(204).end();
  });

  router.get('/:id/recommendations', (req, res) => {
    const listId = parseId(req.params.id, 'id');
    let limit = DEFAULT_RECOMMENDATION_LIMIT;
    if (req.query.limit !== undefined) {
      limit = Number(req.query.limit);
      if (!Number.isInteger(limit) || limit < 1) {
        throw new BadRequestError('limit must be a positive integer');
      }
    }
    res.json({ items: recommendations.recommend(listId, limit) });
  });

  return router;
}

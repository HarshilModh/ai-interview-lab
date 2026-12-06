import { Router } from 'express';
import { userOf } from '../middleware/currentUser';
import type { ModerationService } from '../services/moderationService';
import type { PostService } from '../services/postService';
import { parseId } from '../utils/ids';

export function postRoutes(posts: PostService, moderation: ModerationService): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ items: posts.listBoard(userOf(res)) });
  });

  router.post('/', (req, res) => {
    res.status(201).json(posts.createPost(userOf(res), req.body?.body));
  });

  router.get('/:id', (req, res) => {
    res.json(posts.getPost(userOf(res), parseId(req.params.id, 'id')));
  });

  router.post('/:id/reports', (req, res) => {
    res.status(201).json(moderation.report(userOf(res), parseId(req.params.id, 'id'), req.body?.reason));
  });

  router.post('/:id/unhide', (req, res) => {
    res.json(moderation.unhide(userOf(res), parseId(req.params.id, 'id')));
  });

  return router;
}

import { Router } from 'express';
import { userOf } from '../middleware/currentUser';
import type { CommentService } from '../services/commentService';
import { parseId } from '../utils/ids';

export function commentRoutes(comments: CommentService): Router {
  const router = Router();

  router.delete('/:id', (req, res) => {
    comments.deleteComment(userOf(res), parseId(req.params.id, 'id'));
    res.status(204).end();
  });

  return router;
}

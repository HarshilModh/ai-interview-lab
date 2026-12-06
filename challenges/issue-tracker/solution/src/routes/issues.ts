import { Router } from 'express';
import { userOf } from '../middleware/currentUser';
import type { CommentService } from '../services/commentService';
import type { IssueService } from '../services/issueService';
import { parseId } from '../utils/ids';

export function issueRoutes(issues: IssueService, comments: CommentService): Router {
  const router = Router();

  router.get('/:id', (req, res) => {
    res.json(issues.getIssue(userOf(res), parseId(req.params.id, 'id')));
  });

  router.patch('/:id/status', (req, res) => {
    res.json(issues.changeStatus(userOf(res), parseId(req.params.id, 'id'), req.body?.status));
  });

  router.patch('/:id/assignee', (req, res) => {
    res.json(issues.assign(userOf(res), parseId(req.params.id, 'id'), req.body?.assigneeId));
  });

  router.get('/:id/comments', (req, res) => {
    res.json({ items: comments.listComments(userOf(res), parseId(req.params.id, 'id')) });
  });

  router.post('/:id/comments', (req, res) => {
    res.status(201).json(comments.addComment(userOf(res), parseId(req.params.id, 'id'), req.body?.body));
  });

  return router;
}

import { Router } from 'express';
import { userOf } from '../middleware/currentUser';
import type { IssueService } from '../services/issueService';
import type { ProjectService } from '../services/projectService';
import { parseId } from '../utils/ids';

export function projectRoutes(projects: ProjectService, issues: IssueService): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ items: projects.listForUser(userOf(res).id) });
  });

  router.get('/:id/issues', (req, res) => {
    const projectId = parseId(req.params.id, 'id');
    res.json(issues.listIssues(userOf(res), projectId, req.query as Record<string, unknown>));
  });

  router.post('/:id/issues', (req, res) => {
    const projectId = parseId(req.params.id, 'id');
    res.status(201).json(issues.createIssue(userOf(res), projectId, req.body ?? {}));
  });

  return router;
}

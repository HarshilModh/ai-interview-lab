import express from 'express';
import type { Db } from './db/connection';
import { currentUser } from './middleware/currentUser';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { CommentRepository } from './repositories/commentRepository';
import { IssueRepository } from './repositories/issueRepository';
import { ProjectRepository } from './repositories/projectRepository';
import { UserRepository } from './repositories/userRepository';
import { commentRoutes } from './routes/comments';
import { issueRoutes } from './routes/issues';
import { projectRoutes } from './routes/projects';
import { CommentService } from './services/commentService';
import { IssueService } from './services/issueService';
import { ProjectService } from './services/projectService';

export function createApp(db: Db): express.Express {
  const users = new UserRepository(db);
  const issueRepo = new IssueRepository(db);

  const projects = new ProjectService(new ProjectRepository(db));
  const issues = new IssueService(issueRepo, projects);
  const comments = new CommentService(new CommentRepository(db), issueRepo, issues, projects);

  const app = express();
  app.use(express.json());
  app.use(currentUser(users));
  app.use('/projects', projectRoutes(projects, issues));
  app.use('/issues', issueRoutes(issues, comments));
  app.use('/comments', commentRoutes(comments));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

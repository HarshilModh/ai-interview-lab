import express from 'express';
import { type Clock, systemClock } from './clock';
import type { Db } from './db/connection';
import { currentUser } from './middleware/currentUser';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { OutboxRepository } from './repositories/outboxRepository';
import { PostRepository } from './repositories/postRepository';
import { ReportRepository } from './repositories/reportRepository';
import { ResetTokenRepository } from './repositories/resetTokenRepository';
import { UserRepository } from './repositories/userRepository';
import { passwordResetRoutes } from './routes/passwordResets';
import { postRoutes } from './routes/posts';
import { sessionRoutes } from './routes/sessions';
import { AuthService } from './services/authService';
import { ModerationService } from './services/moderationService';
import { PasswordResetService } from './services/passwordResetService';
import { PostService } from './services/postService';

export function createApp(db: Db, clock: Clock = systemClock): express.Express {
  const users = new UserRepository(db);
  const postRepo = new PostRepository(db);

  const auth = new AuthService(users);
  const resets = new PasswordResetService(users, new ResetTokenRepository(db), new OutboxRepository(db), clock);
  const posts = new PostService(postRepo, clock);
  const moderation = new ModerationService(postRepo, new ReportRepository(db), clock);

  const app = express();
  app.use(express.json());
  // Signing in and resetting a password happen before anyone is known.
  app.use('/sessions', sessionRoutes(auth));
  app.use('/password-resets', passwordResetRoutes(resets));
  app.use('/posts', currentUser(users), postRoutes(posts, moderation));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

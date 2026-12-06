import { type Clock, timestamp } from '../clock';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors';
import type { Post, Report } from '../models/post';
import type { User } from '../models/user';
import type { PostRepository } from '../repositories/postRepository';
import type { ReportRepository } from '../repositories/reportRepository';

/** A post is hidden once this many different people have reported it. */
export const REPORTS_TO_HIDE = 3;

export class ModerationService {
  constructor(
    private readonly posts: PostRepository,
    private readonly reports: ReportRepository,
    private readonly clock: Clock,
  ) {}

  report(user: User, postId: number, reason: unknown): Report {
    const post = this.posts.findById(postId);
    if (!post) throw new NotFoundError('Post not found');
    if (post.authorId === user.id) {
      throw new BadRequestError('You cannot report your own post');
    }
    if (typeof reason !== 'string' || reason.trim() === '') {
      throw new BadRequestError('reason is required');
    }
    const report = this.reports.add(postId, user.id, reason.trim(), timestamp(this.clock));
    if (!post.hidden && this.reports.countReporters(postId) >= REPORTS_TO_HIDE) {
      this.posts.setHidden(postId, true);
    }
    return report;
  }

  /** Moderators can put a hidden post back; its reports are cleared. */
  unhide(user: User, postId: number): Post {
    if (user.role !== 'moderator') {
      throw new ForbiddenError('Only moderators can unhide posts');
    }
    const post = this.posts.findById(postId);
    if (!post) throw new NotFoundError('Post not found');
    this.posts.setHidden(postId, false);
    this.reports.clear(postId);
    return this.posts.findById(postId)!;
  }
}

import { BadRequestError, ForbiddenError, NotFoundError } from '../errors';
import type { Comment } from '../models/comment';
import type { User } from '../models/user';
import type { CommentRepository } from '../repositories/commentRepository';
import type { IssueRepository } from '../repositories/issueRepository';
import type { IssueService } from './issueService';
import type { ProjectService } from './projectService';

export class CommentService {
  constructor(
    private readonly comments: CommentRepository,
    private readonly issueRepo: IssueRepository,
    private readonly issues: IssueService,
    private readonly projects: ProjectService,
  ) {}

  listComments(user: User, issueId: number): Comment[] {
    this.issues.requireIssueForMember(user, issueId);
    return this.comments.findByIssue(issueId);
  }

  addComment(user: User, issueId: number, body: unknown): Comment {
    const issue = this.issues.requireIssueForMember(user, issueId);
    if (typeof body !== 'string' || body.trim() === '') {
      throw new BadRequestError('body is required');
    }
    const comment = this.comments.add(issue.id, user.id, body.trim());
    this.issueRepo.incrementCommentCount(issue.id);
    return comment;
  }

  /** Only the comment's author or the project's owner may delete a comment. */
  deleteComment(user: User, commentId: number): void {
    const comment = this.comments.findById(commentId);
    if (!comment) throw new NotFoundError('Comment not found');
    const issue = this.issues.requireIssueForMember(user, comment.issueId);
    const project = this.projects.requireProject(issue.projectId);
    if (comment.authorId !== user.id && project.ownerId !== user.id) {
      throw new ForbiddenError('Only the author or the project owner can delete this comment');
    }
    this.comments.remove(commentId);
    this.issueRepo.decrementCommentCount(issue.id);
  }
}

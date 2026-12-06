import { BadRequestError, ConflictError, NotFoundError } from '../errors';
import { type Issue, isPriority, isStatus } from '../models/issue';
import type { User } from '../models/user';
import type { IssueRepository } from '../repositories/issueRepository';
import { parseId } from '../utils/ids';
import { type Page, parsePageRequest } from '../utils/pagination';
import type { ProjectService } from './projectService';
import { canMove } from './workflow';

export interface IssueInput {
  title?: unknown;
  priority?: unknown;
  assigneeId?: unknown;
}

export class IssueService {
  constructor(
    private readonly issues: IssueRepository,
    private readonly projects: ProjectService,
  ) {}

  listIssues(user: User, projectId: number, query: Record<string, unknown>): Page<Issue> {
    this.projects.requireMember(projectId, user.id);
    if (query.status !== undefined && !isStatus(query.status)) {
      throw new BadRequestError('status must be one of open, in_progress, closed');
    }
    const status = query.status;
    const page = parsePageRequest(query);
    if (query.assignee !== undefined) {
      return this.issues.findByAssignee(projectId, parseId(query.assignee, 'assignee'), status, page);
    }
    return this.issues.findByProject(projectId, status, page);
  }

  createIssue(user: User, projectId: number, input: IssueInput): Issue {
    this.projects.requireMember(projectId, user.id);
    const title = input.title;
    if (typeof title !== 'string' || title.trim() === '') {
      throw new BadRequestError('title is required');
    }
    const priority = input.priority ?? 'medium';
    if (!isPriority(priority)) {
      throw new BadRequestError('priority must be low, medium or high');
    }
    const assigneeId = this.parseAssignee(projectId, input.assigneeId);
    return this.issues.create({ projectId, title: title.trim(), priority, assigneeId, createdBy: user.id });
  }

  getIssue(user: User, issueId: number): Issue {
    return this.requireIssueForMember(user, issueId);
  }

  changeStatus(user: User, issueId: number, status: unknown): Issue {
    const issue = this.requireIssueForMember(user, issueId);
    if (!isStatus(status)) {
      throw new BadRequestError('status must be one of open, in_progress, closed');
    }
    if (!canMove(issue.status, status)) {
      throw new ConflictError(`An issue cannot go from ${issue.status} to ${status}`);
    }
    this.issues.setStatus(issueId, status);
    return this.requireIssue(issueId);
  }

  assign(user: User, issueId: number, assigneeId: unknown): Issue {
    const issue = this.requireIssueForMember(user, issueId);
    this.issues.setAssignee(issueId, this.parseAssignee(issue.projectId, assigneeId));
    return this.requireIssue(issueId);
  }

  requireIssue(issueId: number): Issue {
    const issue = this.issues.findById(issueId);
    if (!issue) throw new NotFoundError('Issue not found');
    return issue;
  }

  /** The issue, if the user belongs to its project. */
  requireIssueForMember(user: User, issueId: number): Issue {
    const issue = this.requireIssue(issueId);
    this.projects.requireMember(issue.projectId, user.id);
    return issue;
  }

  private parseAssignee(projectId: number, raw: unknown): number | null {
    if (raw === undefined || raw === null) return null;
    const assigneeId = parseId(raw, 'assigneeId');
    if (!this.projects.isMember(projectId, assigneeId)) {
      throw new BadRequestError('The assignee must be a member of the project');
    }
    return assigneeId;
  }
}

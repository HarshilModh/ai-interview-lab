import { ForbiddenError, NotFoundError } from '../errors';
import type { Project, ProjectMembership } from '../models/project';
import type { ProjectRepository } from '../repositories/projectRepository';

export class ProjectService {
  constructor(private readonly projects: ProjectRepository) {}

  listForUser(userId: number): ProjectMembership[] {
    return this.projects.findForUser(userId);
  }

  requireProject(projectId: number): Project {
    const project = this.projects.findById(projectId);
    if (!project) throw new NotFoundError('Project not found');
    return project;
  }

  /** The project, if the user belongs to it. */
  requireMember(projectId: number, userId: number): Project {
    const project = this.requireProject(projectId);
    if (!this.projects.isMember(projectId, userId)) {
      throw new ForbiddenError('You are not a member of this project');
    }
    return project;
  }

  isMember(projectId: number, userId: number): boolean {
    return this.projects.isMember(projectId, userId);
  }
}

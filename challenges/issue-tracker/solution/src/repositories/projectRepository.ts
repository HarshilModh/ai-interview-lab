import type { Db } from '../db/connection';
import type { Project, ProjectMembership, Role } from '../models/project';

interface ProjectRow {
  id: number;
  name: string;
  owner_id: number;
}

function toModel(row: ProjectRow): Project {
  return { id: row.id, name: row.name, ownerId: row.owner_id };
}

export class ProjectRepository {
  constructor(private readonly db: Db) {}

  findById(id: number): Project | undefined {
    const row = this.db.prepare('SELECT id, name, owner_id FROM projects WHERE id = ?').get(id) as ProjectRow | undefined;
    return row ? toModel(row) : undefined;
  }

  findForUser(userId: number): ProjectMembership[] {
    const rows = this.db
      .prepare(
        `SELECT p.id, p.name, p.owner_id, m.role
           FROM projects p
           JOIN project_members m ON m.project_id = p.id
          WHERE m.user_id = ?
          ORDER BY p.id`,
      )
      .all(userId) as (ProjectRow & { role: Role })[];
    return rows.map((row) => ({ ...toModel(row), role: row.role }));
  }

  isMember(projectId: number, userId: number): boolean {
    const row = this.db
      .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
      .get(projectId, userId);
    return row !== undefined;
  }
}

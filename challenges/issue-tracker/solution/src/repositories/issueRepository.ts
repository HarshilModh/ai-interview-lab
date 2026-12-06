import type { Db } from '../db/connection';
import type { Issue, IssueStatus, NewIssue } from '../models/issue';
import { type Page, type PageRequest, toOffset } from '../utils/pagination';

interface IssueRow {
  id: number;
  project_id: number;
  title: string;
  status: IssueStatus;
  priority: Issue['priority'];
  assignee_id: number | null;
  created_by: number;
  comment_count: number;
  created_at: string;
}

const COLUMNS = 'id, project_id, title, status, priority, assignee_id, created_by, comment_count, created_at';

function toModel(row: IssueRow): Issue {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    status: row.status,
    priority: row.priority,
    assigneeId: row.assignee_id,
    createdBy: row.created_by,
    commentCount: row.comment_count,
    createdAt: row.created_at,
  };
}

export class IssueRepository {
  constructor(private readonly db: Db) {}

  findById(id: number): Issue | undefined {
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM issues WHERE id = ?`).get(id) as IssueRow | undefined;
    return row ? toModel(row) : undefined;
  }

  findByProject(projectId: number, status: IssueStatus | undefined, page: PageRequest): Page<Issue> {
    const where = status ? 'project_id = ? AND status = ?' : 'project_id = ?';
    const params: unknown[] = status ? [projectId, status] : [projectId];
    return this.page(where, params, page);
  }

  findByAssignee(projectId: number, assigneeId: number, status: IssueStatus | undefined, page: PageRequest): Page<Issue> {
    const where = 'project_id = ? AND assignee_id = ?' + (status ? ' AND status = ?' : '');
    const params: unknown[] = status ? [projectId, assigneeId, status] : [projectId, assigneeId];
    return this.page(where, params, page);
  }

  create(issue: NewIssue): Issue {
    const createdAt = new Date().toISOString();
    const result = this.db
      .prepare(
        `INSERT INTO issues (project_id, title, status, priority, assignee_id, created_by, created_at)
         VALUES (?, ?, 'open', ?, ?, ?, ?)`,
      )
      .run(issue.projectId, issue.title, issue.priority, issue.assigneeId, issue.createdBy, createdAt);
    return this.findById(Number(result.lastInsertRowid))!;
  }

  setStatus(id: number, status: IssueStatus): void {
    this.db.prepare('UPDATE issues SET status = ? WHERE id = ?').run(status, id);
  }

  setAssignee(id: number, assigneeId: number | null): void {
    this.db.prepare('UPDATE issues SET assignee_id = ? WHERE id = ?').run(assigneeId, id);
  }

  incrementCommentCount(id: number): void {
    this.db.prepare('UPDATE issues SET comment_count = comment_count + 1 WHERE id = ?').run(id);
  }

  decrementCommentCount(id: number): void {
    this.db.prepare('UPDATE issues SET comment_count = comment_count - 1 WHERE id = ?').run(id);
  }

  private page(where: string, params: unknown[], page: PageRequest): Page<Issue> {
    const rows = this.db
      .prepare(`SELECT ${COLUMNS} FROM issues WHERE ${where} ORDER BY id LIMIT ? OFFSET ?`)
      .all(...params, page.pageSize, toOffset(page)) as IssueRow[];
    const { total } = this.db.prepare(`SELECT COUNT(*) AS total FROM issues WHERE ${where}`).get(...params) as { total: number };
    return { items: rows.map(toModel), total, page: page.page, pageSize: page.pageSize };
  }
}

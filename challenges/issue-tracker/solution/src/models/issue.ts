export const STATUSES = ['open', 'in_progress', 'closed'] as const;
export type IssueStatus = (typeof STATUSES)[number];

export const PRIORITIES = ['low', 'medium', 'high'] as const;
export type Priority = (typeof PRIORITIES)[number];

export interface Issue {
  id: number;
  projectId: number;
  title: string;
  status: IssueStatus;
  priority: Priority;
  assigneeId: number | null;
  createdBy: number;
  commentCount: number;
  createdAt: string;
}

export interface NewIssue {
  projectId: number;
  title: string;
  priority: Priority;
  assigneeId: number | null;
  createdBy: number;
}

export function isStatus(value: unknown): value is IssueStatus {
  return typeof value === 'string' && (STATUSES as readonly string[]).includes(value);
}

export function isPriority(value: unknown): value is Priority {
  return typeof value === 'string' && (PRIORITIES as readonly string[]).includes(value);
}

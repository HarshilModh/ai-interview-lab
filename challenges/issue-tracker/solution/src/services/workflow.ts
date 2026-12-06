import type { IssueStatus } from '../models/issue';

/**
 * Where an issue may go from each status. A closed issue has to be reopened
 * before anyone works on it again.
 */
const TRANSITIONS: Record<IssueStatus, IssueStatus[]> = {
  open: ['in_progress', 'closed'],
  in_progress: ['open', 'closed'],
  closed: ['open'],
};

export function canMove(from: IssueStatus, to: unknown): to is IssueStatus {
  return typeof to === 'string' && (TRANSITIONS[from] as string[]).includes(to);
}

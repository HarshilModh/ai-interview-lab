import { BadRequestError } from '../errors';

export interface PageRequest {
  page: number;
  pageSize: number;
}

export const DEFAULT_PAGE_SIZE = 10;
export const MAX_PAGE_SIZE = 50;

function toPositiveInt(raw: unknown, name: string, fallback: number): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    throw new BadRequestError(`${name} must be a positive integer`);
  }
  return n;
}

export function parsePageRequest(query: Record<string, unknown>): PageRequest {
  const page = toPositiveInt(query.page, 'page', 1);
  const pageSize = Math.min(toPositiveInt(query.pageSize, 'pageSize', DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);
  return { page, pageSize };
}

/** Number of rows to skip to reach the first row of the requested page. */
export function toOffset({ page, pageSize }: PageRequest): number {
  return (page - 1) * pageSize;
}

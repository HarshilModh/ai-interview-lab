import type { Db } from '../db/connection';
import { Fields } from './fields';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;

/** The query of a request for a page, as it came in. */
export interface PageQuery {
  page?: unknown;
  page_size?: unknown;
}

export interface PageRequest {
  /** Pages start at 1. */
  page: number;
  pageSize: number;
}

export interface Page<T> extends PageRequest {
  items: T[];
  /** Rows on all pages together. */
  total: number;
}

export function parsePageRequest(query: PageQuery): PageRequest {
  const fields = new Fields(query);
  const page = fields.wholeNumber('page', { min: 1, fallback: 1 });
  const pageSize = fields.wholeNumber('page_size', { min: 1, max: MAX_PAGE_SIZE, fallback: DEFAULT_PAGE_SIZE });
  fields.check();
  return { page, pageSize };
}

/** One page of the rows a query finds. */
export function selectPage<Row, T>(
  db: Db,
  sql: string,
  params: Record<string, unknown>,
  { page, pageSize }: PageRequest,
  toModel: (row: Row) => T,
): Page<T> {
  const rows = db
    .prepare(`${sql} LIMIT @limit OFFSET @offset`)
    .all({ ...params, limit: pageSize, offset: (page - 1) * pageSize }) as Row[];
  const { total } = db.prepare(`SELECT COUNT(*) AS total FROM (${sql})`).get(params) as { total: number };
  return { items: rows.map(toModel), total, page, pageSize };
}

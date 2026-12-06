import { BadRequestError } from '../errors';

export function parseId(raw: unknown, name: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    throw new BadRequestError(`${name} must be a positive integer`);
  }
  return n;
}

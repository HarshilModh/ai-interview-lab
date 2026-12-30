import type { NextFunction, Request, Response } from 'express';
import { HttpError, ValidationError } from '../errors';

/** Every error has the shape { "error": "..." }; invalid input also lists its fields. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ValidationError) {
    res.status(err.status).json({ error: err.message, fields: err.fields });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: 'the request body is not valid JSON' });
    return;
  }
  res.status(500).json({ error: 'internal server error' });
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: 'not found' });
}

/** For a path that exists but does not answer to this method. */
export function methodNotAllowed(req: Request, res: Response): void {
  res.status(405).json({ error: `Method "${req.method}" not allowed.` });
}

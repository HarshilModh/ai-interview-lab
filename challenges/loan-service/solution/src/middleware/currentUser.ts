import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors';
import type { User } from '../models/user';
import type { UserRepository } from '../repositories/userRepository';

/**
 * Identifies the caller from the X-User-Id header. This stands in for real
 * authentication: every request must name a known user.
 */
export function currentUser(users: UserRepository) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const raw = req.header('X-User-Id');
    if (raw === undefined) {
      next(new UnauthorizedError('X-User-Id header is required'));
      return;
    }
    const id = Number(raw);
    const user = Number.isInteger(id) ? users.findById(id) : undefined;
    if (!user) {
      next(new UnauthorizedError('Unknown user'));
      return;
    }
    res.locals.user = user;
    next();
  };
}

export function userOf(res: Response): User {
  return res.locals.user as User;
}

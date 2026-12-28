import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../errors';
import type { User } from '../models/user';
import type { UserRepository } from '../repositories/userRepository';

/** The acting user is named in the X-User-Id header, a stand-in for real authentication. */
export function currentUser(users: UserRepository) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const raw = req.header('X-User-Id') ?? '';
    const user = /^\d+$/.test(raw) ? users.findById(Number(raw)) : undefined;
    if (!user) {
      next(new UnauthorizedError('a known user is required in the X-User-Id header'));
      return;
    }
    res.locals.user = user;
    next();
  };
}

export function userOf(res: Response): User {
  return res.locals.user as User;
}

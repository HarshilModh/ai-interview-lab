import { UnauthorizedError } from '../errors';
import type { User } from '../models/user';
import type { UserRepository } from '../repositories/userRepository';
import { verifyPassword } from '../utils/passwords';

export class AuthService {
  constructor(private readonly users: UserRepository) {}

  signIn(email: unknown, password: unknown): User {
    const user = typeof email === 'string' ? this.users.findByEmail(email.trim()) : undefined;
    if (!user || typeof password !== 'string' || !verifyPassword(password, user.passwordHash, user.passwordSalt)) {
      throw new UnauthorizedError('Wrong email or password');
    }
    return { id: user.id, name: user.name, email: user.email, role: user.role };
  }
}

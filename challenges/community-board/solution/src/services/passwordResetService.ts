import { type Clock, timestamp } from '../clock';
import { BadRequestError } from '../errors';
import type { ResetToken } from '../models/resetToken';
import type { OutboxRepository } from '../repositories/outboxRepository';
import type { ResetTokenRepository } from '../repositories/resetTokenRepository';
import type { UserRepository } from '../repositories/userRepository';
import { hashPassword, hashToken, newToken } from '../utils/passwords';

export const RESET_LINK_TTL_MS = 30 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 8;

export class PasswordResetService {
  constructor(
    private readonly users: UserRepository,
    private readonly tokens: ResetTokenRepository,
    private readonly outbox: OutboxRepository,
    private readonly clock: Clock,
  ) {}

  /**
   * Emails a reset link if the address has an account. The answer is the same
   * either way, so the endpoint cannot be used to find out who has an account.
   */
  requestReset(email: unknown): void {
    if (typeof email !== 'string' || email.trim() === '') {
      throw new BadRequestError('email is required');
    }
    const user = this.users.findByEmail(email.trim());
    if (!user) return;

    // Only the newest link works.
    this.tokens.deleteUnused(user.id);
    const { token, tokenHash } = newToken();
    this.tokens.create(user.id, tokenHash, this.clock.now() + RESET_LINK_TTL_MS);
    this.outbox.add(
      user.email,
      'Reset your password',
      `Someone asked to reset your password. Open https://board.example/reset?token=${token} within 30 minutes to choose a new one.`,
      timestamp(this.clock),
    );
  }

  resetPassword(token: string, password: unknown): void {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      throw new BadRequestError(`The new password must be at least ${MIN_PASSWORD_LENGTH} characters`);
    }
    const stored = this.tokens.findByHash(hashToken(token));
    if (!stored || stored.usedAt !== null || this.isExpired(stored)) {
      throw new BadRequestError('This reset link is invalid or has expired');
    }
    const { hash, salt } = hashPassword(password);
    this.users.setPassword(stored.userId, hash, salt);
    this.tokens.markUsed(stored.id, timestamp(this.clock));
  }

  private isExpired(token: ResetToken): boolean {
    return token.expiresAt <= this.clock.now();
  }
}

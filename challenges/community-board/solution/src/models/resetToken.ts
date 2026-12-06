export interface ResetToken {
  id: number;
  userId: number;
  /** Milliseconds since the epoch. */
  expiresAt: number;
  usedAt: string | null;
}

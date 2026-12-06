import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

// A low cost keeps the tests fast; a real deployment would use the defaults or higher.
const SCRYPT = { N: 1024, r: 8, p: 1 };

export function hashPassword(password: string, salt = randomBytes(16).toString('hex')): { hash: string; salt: string } {
  return { hash: scryptSync(password, salt, 32, SCRYPT).toString('hex'), salt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const candidate = scryptSync(password, salt, 32, SCRYPT);
  return timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}

/** A random token to put in a link, and the hash that is stored instead of it. */
export function newToken(): { token: string; tokenHash: string } {
  const token = randomBytes(16).toString('hex');
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

import type { Database } from 'better-sqlite3';
import { hashPassword } from '../utils/passwords';

// Ids are fixed so tests and the README can refer to them. Every seeded
// password is the user's name in lower case followed by "-password-1".
const USERS: [id: number, name: string, email: string, role: 'member' | 'moderator'][] = [
  [1, 'Mia', 'mia@example.com', 'member'],
  [2, 'Noor', 'noor@example.com', 'member'],
  [3, 'Oli', 'oli@example.com', 'member'],
  [4, 'Pat', 'pat@example.com', 'moderator'],
  [5, 'Quinn', 'quinn@example.com', 'member'],
];

export function seed(db: Database): void {
  const insert = db.prepare(
    'INSERT INTO users (id, name, email, role, password_hash, password_salt) VALUES (?, ?, ?, ?, ?, ?)',
  );
  db.transaction(() => {
    for (const [id, name, email, role] of USERS) {
      const { hash, salt } = hashPassword(`${name.toLowerCase()}-password-1`, `seed-salt-${id}`);
      insert.run(id, name, email, role, hash, salt);
    }
  })();
}

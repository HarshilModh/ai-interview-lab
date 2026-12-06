import type { Database } from 'better-sqlite3';

// Ids are fixed so tests and the README can refer to them.
const USERS: [id: number, name: string, role: 'borrower' | 'lender'][] = [
  [1, 'Ana', 'borrower'],
  [2, 'Bo', 'borrower'],
  [3, 'Lou', 'lender'],
];

export function seed(db: Database): void {
  const user = db.prepare('INSERT INTO users (id, name, role) VALUES (?, ?, ?)');
  db.transaction(() => {
    for (const row of USERS) user.run(...row);
  })();
}

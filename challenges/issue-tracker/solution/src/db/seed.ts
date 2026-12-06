import type { Database } from 'better-sqlite3';

// Ids are fixed so tests and the README can refer to them.
const USERS: [id: number, name: string][] = [
  [1, 'Ada'],
  [2, 'Ben'],
  [3, 'Cleo'],
  [4, 'Dev'],
  [5, 'Eli'],
];

const PROJECTS: [id: number, name: string, ownerId: number][] = [
  [1, 'Website', 1],
  [2, 'Mobile app', 3],
];

const MEMBERS: [projectId: number, userId: number, role: 'owner' | 'member'][] = [
  [1, 1, 'owner'],
  [1, 2, 'member'],
  [1, 3, 'member'],
  [2, 3, 'owner'],
  [2, 4, 'member'],
];

export function seed(db: Database): void {
  const user = db.prepare('INSERT INTO users (id, name) VALUES (?, ?)');
  const project = db.prepare('INSERT INTO projects (id, name, owner_id) VALUES (?, ?, ?)');
  const member = db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)');
  db.transaction(() => {
    for (const row of USERS) user.run(...row);
    for (const row of PROJECTS) project.run(...row);
    for (const row of MEMBERS) member.run(...row);
  })();
}

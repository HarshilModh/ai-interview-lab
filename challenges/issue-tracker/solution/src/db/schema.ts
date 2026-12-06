export const SCHEMA = `
  CREATE TABLE users (
    id    INTEGER PRIMARY KEY,
    name  TEXT NOT NULL
  );

  CREATE TABLE projects (
    id        INTEGER PRIMARY KEY,
    name      TEXT    NOT NULL,
    owner_id  INTEGER NOT NULL REFERENCES users(id)
  );

  CREATE TABLE project_members (
    project_id  INTEGER NOT NULL REFERENCES projects(id),
    user_id     INTEGER NOT NULL REFERENCES users(id),
    role        TEXT    NOT NULL CHECK (role IN ('owner', 'member')),
    PRIMARY KEY (project_id, user_id)
  );

  CREATE TABLE issues (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id     INTEGER NOT NULL REFERENCES projects(id),
    title          TEXT    NOT NULL,
    status         TEXT    NOT NULL CHECK (status IN ('open', 'in_progress', 'closed')),
    priority       TEXT    NOT NULL CHECK (priority IN ('low', 'medium', 'high')),
    assignee_id    INTEGER REFERENCES users(id),
    created_by     INTEGER NOT NULL REFERENCES users(id),
    comment_count  INTEGER NOT NULL DEFAULT 0,
    created_at     TEXT    NOT NULL
  );

  CREATE TABLE comments (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    issue_id    INTEGER NOT NULL REFERENCES issues(id),
    author_id   INTEGER NOT NULL REFERENCES users(id),
    body        TEXT    NOT NULL,
    created_at  TEXT    NOT NULL
  );

  CREATE INDEX idx_issues_project ON issues(project_id);
  CREATE INDEX idx_comments_issue ON comments(issue_id);
`;

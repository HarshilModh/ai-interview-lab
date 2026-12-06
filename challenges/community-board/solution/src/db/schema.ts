export const SCHEMA = `
  CREATE TABLE users (
    id             INTEGER PRIMARY KEY,
    name           TEXT NOT NULL,
    email          TEXT NOT NULL UNIQUE COLLATE NOCASE,
    role           TEXT NOT NULL CHECK (role IN ('member', 'moderator')),
    password_hash  TEXT NOT NULL,
    password_salt  TEXT NOT NULL
  );

  CREATE TABLE reset_tokens (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id),
    token_hash  TEXT    NOT NULL UNIQUE,
    expires_at  INTEGER NOT NULL,
    used_at     TEXT
  );

  CREATE TABLE outbox (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    to_email  TEXT NOT NULL,
    subject   TEXT NOT NULL,
    body      TEXT NOT NULL,
    sent_at   TEXT NOT NULL
  );

  CREATE TABLE posts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id   INTEGER NOT NULL REFERENCES users(id),
    body        TEXT    NOT NULL,
    hidden      INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL
  );

  CREATE TABLE reports (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id      INTEGER NOT NULL REFERENCES posts(id),
    reporter_id  INTEGER NOT NULL REFERENCES users(id),
    reason       TEXT    NOT NULL,
    created_at   TEXT    NOT NULL
  );

  CREATE INDEX idx_reports_post ON reports(post_id);
`;

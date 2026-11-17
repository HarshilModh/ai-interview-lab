export const SCHEMA = `
  CREATE TABLE movies (
    id      INTEGER PRIMARY KEY,
    title   TEXT    NOT NULL,
    genre   TEXT    NOT NULL,
    year    INTEGER NOT NULL,
    rating  REAL    NOT NULL
  );

  CREATE TABLE lists (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    created_at  TEXT NOT NULL
  );

  CREATE TABLE list_items (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    list_id   INTEGER NOT NULL REFERENCES lists(id),
    movie_id  INTEGER NOT NULL REFERENCES movies(id),
    watched   INTEGER NOT NULL DEFAULT 0,
    added_at  TEXT    NOT NULL
  );

  CREATE INDEX idx_list_items_list ON list_items(list_id);
`;

export const SCHEMA = `
  CREATE TABLE users (
    id    INTEGER PRIMARY KEY,
    name  TEXT NOT NULL
  );

  CREATE TABLE events (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    organizer_id  INTEGER NOT NULL REFERENCES users(id),
    title         TEXT    NOT NULL,
    starts_at     INTEGER NOT NULL,
    capacity      INTEGER NOT NULL,
    price_cents   INTEGER NOT NULL,
    status        TEXT    NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled')),
    created_at    INTEGER NOT NULL
  );

  CREATE TABLE bookings (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id     INTEGER NOT NULL REFERENCES events(id),
    user_id      INTEGER NOT NULL REFERENCES users(id),
    seats        INTEGER NOT NULL,
    status       TEXT    NOT NULL CHECK (status IN ('confirmed', 'waitlisted', 'cancelled')),
    total_cents  INTEGER NOT NULL,
    created_at   INTEGER NOT NULL
  );

  CREATE INDEX idx_bookings_event ON bookings(event_id);
  CREATE INDEX idx_bookings_user ON bookings(user_id);
`;

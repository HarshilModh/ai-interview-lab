export const SCHEMA = `
  CREATE TABLE users (
    id    INTEGER PRIMARY KEY,
    name  TEXT NOT NULL,
    role  TEXT NOT NULL CHECK (role IN ('borrower', 'lender'))
  );

  CREATE TABLE loans (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    borrower_id       INTEGER NOT NULL REFERENCES users(id),
    amount_cents      INTEGER NOT NULL,
    term_months       INTEGER NOT NULL,
    annual_rate_bps   INTEGER NOT NULL,
    status            TEXT    NOT NULL CHECK (status IN ('requested', 'funded', 'repaid')),
    total_owed_cents  INTEGER NOT NULL,
    balance_cents     INTEGER NOT NULL,
    requested_at      TEXT    NOT NULL,
    funded_at         TEXT,
    repaid_at         TEXT
  );

  CREATE TABLE payments (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    loan_id       INTEGER NOT NULL REFERENCES loans(id),
    amount_cents  INTEGER NOT NULL,
    paid_at       TEXT    NOT NULL
  );

  CREATE INDEX idx_loans_borrower ON loans(borrower_id);
  CREATE INDEX idx_payments_loan ON payments(loan_id);
`;

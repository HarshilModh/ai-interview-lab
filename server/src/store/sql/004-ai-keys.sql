-- The AI keys people save, encrypted (see accounts/accountKeys.ts). The secret is not in the database.
create table ai_keys (
  owner text not null references "user" ("id") on delete cascade,
  provider text not null check (provider in ('gemini', 'claude')),
  sealed bytea not null,
  primary key (owner, provider)
);

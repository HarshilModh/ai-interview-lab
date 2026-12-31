-- Rounds. Deleting an account deletes its rounds, and deleting a round deletes all that belongs to it.

-- The record is one JSON value. The other columns are computed from it, so they cannot differ from it.
-- Times in it are ISO 8601 in UTC, which sort as text.
create table rounds (
  id text primary key,
  record jsonb not null,
  owner text generated always as (record ->> 'owner') stored not null references "user" ("id") on delete cascade,
  status text generated always as (record ->> 'status') stored not null,
  created_at text collate "C" generated always as (record ->> 'createdAt') stored not null,
  deadline text collate "C" generated always as (record ->> 'deadline') stored
);
create index rounds_of_owner on rounds (owner, created_at desc, id desc);
create index rounds_unfinished on rounds (created_at) where status <> 'ended';

-- The session log. `json` and not `jsonb`: it keeps the text exactly, including characters jsonb refuses.
create table round_events (
  round text not null references rounds (id) on delete cascade,
  seq integer not null,
  ts timestamptz not null,
  type text not null,
  data json not null,
  primary key (round, seq)
);

-- Saved versions of files, compressed (gzip), under the SHA-256 of their content.
create table round_contents (
  round text not null references rounds (id) on delete cascade,
  hash text not null,
  content bytea not null,
  primary key (round, hash)
);

-- The files a round started with: a compressed archive.
create table round_start (
  round text primary key references rounds (id) on delete cascade,
  archive bytea not null
);

-- Test runs. The output is compressed (gzip).
create table round_runs (
  round text not null references rounds (id) on delete cascade,
  run integer not null,
  output bytea not null,
  result json,
  primary key (round, run)
);

create table round_documents (
  round text not null references rounds (id) on delete cascade,
  kind text not null check (kind in ('report', 'narrative')),
  content json not null,
  markdown text not null,
  primary key (round, kind)
);

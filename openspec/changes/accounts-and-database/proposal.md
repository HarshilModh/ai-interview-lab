# Proposal

## Why

Hosted mode can run a round in the cloud, but it does not know who is playing: anyone who can open the page sees every round, all share one AI key, and rounds are files on one computer. It cannot go online like that. This change gives it accounts and a database (`PLAN.md` section 12, piece 2 of 4).

## What Changes

- **Sign-in** with GitHub. There are no passwords. In hosted mode nothing but the sign-in screen works without it.
- **Every round belongs to the account that started it.** For anyone else it does not exist, also not by its address.
- **Each account has its own AI keys**, stored encrypted. Keys in the server's `.env` are no longer used in hosted mode, so the owner never pays for somebody else's prompts.
- **Rounds are kept in a Postgres database** (Neon): the record, the log, saved versions of files, reports, narratives and test results. The server's disk holds only a working copy, which can be lost without losing a round.
- **A "My rounds" page** lists an account's rounds, to continue an open one or to open the report or replay of a finished one.
- Hosted mode no longer records the terminal's raw output, which nothing in the app reads. The commands are still logged.
- **Local mode stays as it is**: no sign-in, no database, files on disk.

The first task group is a trial. If sign-in or the database does not work as described there, the service is chosen again before anything is built on it.

Out of scope, and planned for piece 3: putting the app online, limits per user, deleting a round or an account, terms and a privacy policy, more than one server at a time. Also out of scope: sign-in by email or password, profile pictures, moving local rounds or earlier hosted test rounds into an account, statistics across rounds, payments, and any change to scoring or to how the assistant answers.

## Capabilities

### New Capabilities

- `user-accounts`: signing in and out, what needs an account, and that accounts cannot see each other's rounds.
- `round-history`: the list of an account's rounds.
- `hosted-storage`: what is kept in the database, and what happens when the server's disk or the database is not there.

### Modified Capabilities

- `run-mode`: hosted mode stays on its own computer until it is put online, instead of until it has accounts.
- `assistant`: where a key is saved, and which keys may be used, in each mode.
- `session-log`: the raw terminal output is kept in local mode only.

## Impact

- **Server:** a new `PgStore` beside `FsStore`. The outputs and results of test runs, which are read and written as files today, move behind `Store`. `app.ts` and `terminal.ts` check the account and the owner. The assistant's settings and keys are asked for per account. New routes: `/api/auth/*`, `/api/me`, `GET /api/attempts`.
- **Web app:** a sign-in screen, an account menu and the "My rounds" page, all in hosted mode only.
- **Dependencies:** `better-auth` and `pg` (both MIT), loaded only in hosted mode; `@electric-sql/pglite` (Apache-2.0) for tests, so they need neither a network nor Docker.
- **Configuration, hosted mode only:** `DATABASE_URL`, `REHEARSE_SECRET`, `PUBLIC_URL`, and the ID and secret of the GitHub sign-in. `npm run setup:hosted` also prepares the database.
- **Privacy:** name, email address and the ID at GitHub are stored at Neon, with the rounds and the encrypted AI keys.
- **Money:** nothing. Neon's free plan needs no card, and the sign-in library is free.
- **User steps:** create a Neon project and a GitHub OAuth app, and put their values in `.env`.
- **Order:** `cloud-sandbox` is archived before this change, because this one changes its `run-mode` specification.

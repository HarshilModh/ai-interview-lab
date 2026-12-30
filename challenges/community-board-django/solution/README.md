# Community Board Service

A small REST service for a community message board: members sign in, reset forgotten passwords by email, write posts and report bad ones; moderators look after reported posts.

## Layout

| Folder | Role |
|---|---|
| `board/views` | HTTP handlers: parse the request, call a service, shape the response |
| `board/services` | Business rules: signing in, password resets, the board, moderation |
| `board/repositories` | Database queries |
| `board/serializers` | The JSON that goes out |
| `board/models` | Tables (Django ORM, SQLite) |
| `board/authentication.py` | The current user |
| `board/errors.py`, `ids.py`, `passwords.py` | Error responses, validation, password and token hashing |
| `board/clock.py` | Where the service reads the time (tests pass their own clock) |
| `board/seed.py` | The seeded users |
| `config` | Django settings and the root URLs |
| `tests` | API tests (pytest) |

## Users

Seeded users: 1 Mia, 2 Noor, 3 Oli and 5 Quinn are members; 4 Pat is a moderator. Emails are `<name>@example.com`; each password is the name in lower case followed by `-password-1` (for example `mia-password-1`).

`POST /sessions` checks an email and password. Board requests (`/posts`) name the acting user in an `X-User-Id` header, a stand-in for the session a real client would hold; a missing or unknown user gets 401.

## Password reset

1. `POST /password-resets` with `{ "email": "..." }` always answers 202, whether or not the address has an account, so nobody can use it to find out who is registered. If there is an account, the service writes an email with a reset link to the `outbox` table (a mail relay, not part of this service, delivers it).
2. The link works for 30 minutes, and only once. Asking for a new link makes earlier links stop working. Only a hash of the token is stored.
3. `POST /password-resets/:token` with `{ "password": "..." }` sets the new password (at least 8 characters) and answers 204. An unknown, used or expired link gets 400.

## Moderation

Anyone can report someone else's post, with a reason. Once 3 different people have reported a post it is hidden: it disappears from the board and cannot be opened by members. Moderators still see hidden posts (with `hidden: true`) and can unhide them, which clears their reports.

## API

| Method and path | Purpose |
|---|---|
| `POST /sessions` | Sign in (`{ "email": "...", "password": "..." }`) |
| `POST /password-resets` | Ask for a reset link (`{ "email": "..." }`) |
| `POST /password-resets/:token` | Choose a new password (`{ "password": "..." }`) |
| `GET /posts` | The board, newest first |
| `POST /posts` | Write a post (`{ "body": "..." }`) |
| `GET /posts/:id` | One post |
| `POST /posts/:id/reports` | Report a post (`{ "reason": "..." }`) |
| `POST /posts/:id/unhide` | Unhide a post (moderators) |

## Commands

- Run the tests: `pytest`
- Run one file: `pytest tests/test_reset.py`
- Start the service on port 8080: `python manage.py serve`

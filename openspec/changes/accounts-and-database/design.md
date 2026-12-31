# Design

## Context

Motivation is in `proposal.md`. What the code does today:

- `services.ts` builds hosted mode with `E2BSandbox` and an `FsStore` in `attempts-hosted/`.
- `Store` covers the record, the log, saved file versions, the report and the narrative. Other things are plain files beside them: `workspace/`, `baseline/` (the starting files), each test run's output and result (`meta/runs`, used by `runner.ts`, `finish.ts` and the assistant's prompt) and the terminal's raw output (`meta/terminal`, written and never read).
- `requireAttempt` is the way to a round for every route, the terminal, the timers and the final run. No route lists rounds.
- One `AssistantService` serves everyone. It reads keys from `.env` or from a file in the home folder.

Measured on the 57 rounds on this computer: compressed, the starting files take 70 KB and everything recorded about a round 10 KB (60 KB at most). So 1 GB holds about 8,000 rounds, allowing for the database's own overhead.

Services, read on 30 December 2026:

| | Free | Limit that matters |
|---|---|---|
| Neon Postgres | 1 GB per project, 100 compute hours a month, 5 GB of traffic out; no card | Sleeps after 5 minutes without a query, wakes with the next. Over a limit, writes fail or it stops until the next month; nothing is charged |
| Better Auth 1.7 | MIT library in our own server | None. Works with Express 4 and Postgres |
| Clerk (not chosen) | 50,000 returning users | Test version: 100 users. Going online needs a domain the owner has bought |
| Supabase (not chosen) | 500 MB database, 1 GB of files | Paused after a week without use, started again by hand |

The owner chose Better Auth, GitHub and Google, Neon, and the "My rounds" page on 30 December 2026, and later that day decided to start with GitHub only. Google can be added later without changing stored accounts.

## Goals / Non-Goals

**Goals:** a new route cannot forget to check the owner; the server's disk can be lost at any time; the rest of the server does not know which store it uses; tests need no network.

**Non-Goals:** several servers at once, a connection to the database from the browser, moving rounds between modes, cleaning up old rounds.

## Decisions

### 1. A trial first, with a stop
Group 1 is a throwaway script and page against real accounts. It answers: does sign-in work through the page's address on this computer with GitHub; can the access keys be kept out of the database; how long do a query, a query after sleep and a log entry take; does the library run on PGlite in tests. If something essential fails, the change stops there.

**Results, 30 December 2026** (Neon free plan, Postgres 18.7, from the owner's computer over a direct connection):

| Checked | Result |
|---|---|
| A query | median 32 ms, p90 36 ms (50 times) |
| A log entry | median 32 ms, p90 37 ms; 100 in a row kept their order |
| The first query after 7 idle minutes, with connecting | 1.7, 2.5 and 1.9 s |
| Starting files of a round (70 KB) | stored in 40 ms, read in 36 ms (median of 5) |
| Sign-in with the real GitHub, by the owner | works at `http://localhost:5173`; cancelling gives a message; the second sign-in opened the same account; only the email address is asked for; no access key, picture, IP address or browser in the database |
| The library's tables from `001-accounts.sql` | the library finds nothing missing |
| Sign-in on PGlite, with stand-ins (GitHub, and Google as a second service) | 10 tests pass: first sign-in, second sign-in, second service, unconfirmed address, cancelled, signed out, changed cookie, another website, no access key, picture, IP address or browser stored |

Everything essential works, so the change goes on (the owner started group 2). The script, its page and its tables are removed. What was tested stays: the sign-in settings in `server/src/accounts/auth.ts` with their tests, which the server does not use before group 4.

### 2. Everything in Postgres, no file storage
`PLAN.md` expected a file store beside the database. At 80 KB a round it is not needed, and one service means one account, one failure to handle, and a round that is stored completely or not at all. If it grows, the two tables with file content can move to a file store behind `Store`. Alternative: Neon's own file storage (5 GB free); not used until it is needed.

| Table | Holds |
|---|---|
| `user`, `session`, `account`, `verification` | The sign-in library's own |
| `rounds` | id, owner, the attempt record as JSON; `status`, `created_at` and `deadline` are columns computed from it, so they cannot differ from it |
| `round_events` | round, number, time, type, data |
| `round_contents` | round, hash, compressed content: saved versions |
| `round_start` | round, compressed archive of the starting files |
| `round_runs` | round, number, output, result |
| `round_documents` | round, report or narrative, JSON and Markdown |
| `ai_keys` | owner, provider, encrypted key |
| `server_state` | the installation's name, which marks its cloud sandboxes |

A step of the change adds the tables it needs: `ai_keys` and `server_state` come with groups 5 and 3.4. The record is `jsonb`, for updates in one statement. The log, results and reports are `json`, which keeps text exactly: `jsonb` refuses a NUL character, and candidates choose the names of their tests.

Contents are not shared between rounds, so that a round can later be deleted by itself. Every table refers to its round, and every round to its owner, with deletion passed on.

The structure is in numbered SQL files, each applied once inside a transaction, with a lock so that two do not run at once. The library's tables are generated into such a file and reviewed like the rest. `npm run setup:hosted` applies them. The server only checks the number and stops if it is wrong: a start should never change a database.

`pg` is used directly, without an ORM: about 25 statements, and `Store` is already the abstraction.

### 3. The store's contract
One set of contract tests runs against `FsStore` and against `PgStore` on PGlite, which is Postgres inside the test process.

- `update` replaces the given fields in one statement (`record = record || patch`), so two updates at the same moment both count, as with `FsStore`. Adding cloud use locks the row and waits in the round's queue: time that lies before what is counted already is left out, so the order matters (found on the real database in group 7).
- `appendEvent` keeps the queue per round, so numbers and order are the same. The time is taken when the event happens, not when it is stored. `readEvents` waits for what is still in the queue.
- `list()` of everyone's rounds is no longer part of `Store`.
- New: `putRun`, `getRun` and `lastRun` for test runs, for both stores. `FsStore` writes the same files as today.
- New: `unfinished()` for the start of the server, and `listFor(owner, before)`, 50 at a time.
- `create` takes the owner and the starting files and stores all in one transaction, before the sandbox starts. `AttemptRecord` gets an optional `owner`, which local rounds do not have.

### 4. The server's disk is a working copy
The editor, the assistant's tools, the comparison with the starting files and the scored runs keep working on folders. `requireAttempt` makes missing folders again before anything uses them, with one rebuild at a time as `ensureBaseline` does now:

1. `baseline/` from the stored archive. Not from the challenge, which may have changed since.
2. `workspace/` from the starting files and the latest saved versions in the log, the way the replay finds them.
3. For an open round, `WorkspaceCopy.pull()` then brings the sandbox's files, terminal edits included. It needs nothing but a folder to compare with.

If the sandbox is gone too, step 2 is the result, and the page says so. Files over 1 MB and the "executable" mark are not in the log, so step 2 loses them; the stored report and score do not depend on that.

What building it added:

- The archive uses the two formats of `lab-files.mjs`, so the checks for files from a cloud sandbox also hold here. Links that lead outside are refused as well.
- When a stage unlocks, the stored archive is replaced in the same transaction as the record. So a later change of the challenge does not reach a staged round either.
- The files listed when a round ends count as its last state. Without them, a round that was ended early would come back without its last terminal edits.
- Until the sandbox has answered, a file beside the workspace (`workspace.unchecked`) says that later work may be missing. The next request asks again, and no new sandbox is started before that: it would begin with the older files, and nobody would learn that something was lost.
- When something was lost, the round's record, its log (`files-restored`) and its report say so.
- A round whose sandbox does not start is removed from the database again.
- Everything a terminal prints is kept only where `recordTerminals` is set, which is local mode.

One round was moved at E2B to a server with an empty disk: it was back in 1.6 seconds with the edits made in the terminal. After its sandbox was removed too, it came back from the saved versions, with the notice.

The checks also found a hole in the path guard, which is older than this change. Node's `fs.realpathSync` shortens `folder/..` in a link's target before it looks whether that folder is a link itself, so a link made in a sandbox could make the server read or write a file outside the workspace. The guard now asks the operating system (`realPath` in `workspace.ts`).

Alternative: store the workspace after every change. It would write far more, to protect against something rare.

### 5. Sign-in
- Better Auth answers at `/api/auth/*`, mounted before the JSON parser. It is imported only in the hosted branch of `services.ts`.
- `PUBLIC_URL` is the one address of the app, `http://localhost:5173` by default. The callback addresses, the cookie and the allowed origin follow from it. In hosted mode a page opened at `127.0.0.1` is sent to it, because the cookie would not be valid there. The page server (`web/vite.config.ts`) does this. The address must be `https`, except on `localhost`.
- The cookie is HTTP-only and `SameSite=Lax`, and `Secure` when the address is `https`. A session lasts 7 days and is extended by use.
- The session is also cached in a signed cookie for 5 minutes, which saves a query for most requests. The cost: a session ended elsewhere can work for up to 5 minutes more. Signing out clears both cookies of this browser at once.
- GitHub is the only service for now. Should a second one be added, the same address becomes one account only if that service says that the address is confirmed; the trial showed on PGlite that this works. The library's list of "trusted providers" stays empty, because it would skip that check. Without a confirmed address no account is made either: otherwise somebody could take another person's address and shut them out. The library refuses such a sign-in but still makes the account, so a hook of ours stops that (found in the trial).
- The library turns off its checks of the sending website and of return addresses when it notices a test run. They are switched on explicitly, so that tests see what the server does.
- The library stores the IP address and the browser with every session. A hook removes both before storing (found in the trial).
- Only the four addresses the app uses are answered (start, GitHub's return, who is signed in, sign out). The library has many more, for example to change the name or picture; here they do not exist.
- The library gets a guarded pool (`guardedPool` in `db.ts`), and its messages go through a function of ours. Otherwise its errors would write the database's address in the server's log.
- GitHub is asked only for the email address (`user:email`), not for the library's default, which includes the whole profile.
- Before an account is stored, a hook removes the access, refresh and ID tokens and the picture. The app needs none of them after the sign-in.

### 6. One gate
`app.ts` gets, in this order, for hosted mode: host check, sign-in routes, a gate for everything under `/api`, then the routes.

- The gate lets through only the listed exceptions: `/api/auth/*` and `/api/me`, which says the mode and who is signed in. Everything else gets 401 without a session, so a new route is closed by default.
- For any method that changes something, the `Origin` must be `PUBLIC_URL`. This is checked first, so it covers the sign-in routes too.
- `/api/attempts/:id` and everything under it goes through one check of the owner. Not found and not yours give the same 404. The owner of a round never changes, so the server remembers it and asks the database once.
- The terminal's connection makes the same two checks with the same functions, because it does not pass through Express. It is accepted first and then closed with the reason, because a browser cannot read why a connection was refused. Signing out closes the terminals opened with that sign-in.
- A test walks through all registered routes and tries each without a session and with a stranger's.

The functions are in `accounts/gate.ts`, the order in `app.ts`. Answers of hosted mode are marked `no-store`, so nothing is shown from the browser's memory after signing out.

In local mode the gate is not there. `/api/me` answers `local`, and the page behaves as today.

The server's own work (timers, final runs, clean-up) has no session and uses `requireAttempt` directly.

### 7. AI keys
- `Deps.assistant` becomes a function of the owner. In local mode it returns today's service. In hosted mode it loads the owner's keys and builds the same service from them, so the providers and limits do not change. `.env` keys are left out in one place. A new source, `account`, tells the page where a key is.
- A turn and a narrative use the owner of the round.
- Encryption: AES-256-GCM with a random nonce for each key. Owner and provider are part of what is authenticated, so a copied row does not open.
- `REHEARSE_SECRET` is one random value in `.env`. Two separate secrets are derived from it, one for sessions and one for AI keys. `npm run setup:hosted` shows how to make one if it is missing, and never writes to `.env`. If it is lost, people sign in again and save their keys again; no round is lost.
- The list of keys removed from error messages contains the account's own.
- As built: the keys are read from the database for each request and kept nowhere else, so a saved key counts at once. In hosted mode, asking for the assistant without an owner is an error and not "no key". A turn first claims the round and then loads the keys, because that waits for the database.
- As built: a key that does not open is shown as no key. The reason says that it can no longer be read and must be saved again. This is also what a row copied to another account shows.
- As built: messages for people in hosted mode name no setting of `.env`, and the note on what is sent to the AI provider no longer says that nothing else leaves this machine.

### 8. When the database does not answer
- Queries have a time limit of 10 seconds. `pg` errors become one error with a message for the person. The original goes to the server's log without address, user or password.
- A read, or a change that may be sent twice, is tried again for up to 6 seconds before the person gets the message. Otherwise every save during a short interruption would fail, because each request first reads the round. Starting a round is not tried again.
- A log entry that fails is tried again in its place in the queue, for up to 30 seconds. A saved version of a file waits in the same queue, before the entry that names it. If only the database's answer got lost, the entry is recognised and not stored twice. An action waits at most 2 seconds for its log entry, then goes on, as "logging never blocks" asks. The end of a round waits for the whole queue, because the score is made from the log.
- An entry that still cannot be stored is reported on the server, as with a full disk today.
- The pool closes unused connections after a minute and accepts that Neon closes them when it sleeps. The server has no regular query of its own, so Neon can sleep.

### 9. The page
- Without a session: a sign-in screen in the app's look, with one button and one line on what is stored. The address asked for is kept and opened after the sign-in.
- A 401 during a round shows the same over the page and keeps the editor's unsaved text. GitHub opens in a new tab in that case, so the page is not left.
- The top bar gets the account's name with "My rounds" and "Sign out". Initials instead of a picture.
- `#/rounds` is the list: one row per round, "Load older" at the end. The app's own components, no new library.
- As built: the sign-in screen is split. The form is on the left and an example report in front of its replay on the right, on the painted sky in light and on near-black in dark. Below 1240 pixels the replay goes, below 860 the example stands under the form.
- As built: `Root.tsx` decides who is at the page. While a round waits for a new sign-in, the page under the question cannot be reached, and it asks every 3 seconds and when it gets the focus again. Then the terminal connects again and typing goes on at the same place. If another person signed in, they get a page of their own and nothing of the round.
- As built: signing out clears the round from the address, so the next person at this browser starts at the beginning. Leaving a round with unsaved text asks first.
- As built: a round keeps the title and stack it was played as, so it stays readable in the list when its challenge is gone. It then has no link.
- As built, on request with this group: the challenge page has one notice for rounds that need a key instead of one on each, one stack choice above the list, shorter rows and, in hosted mode, the newest open round at the top. The landing page describes accounts and My rounds as built but not online. It gets no sign-in button before there is an address to lead to.

## Risks / Trade-offs

- [The free plan's limits stop the service, not a bill] → 8,000 rounds and about 400 hours of use a month on the smallest size are far more than building needs. Piece 3 gets limits and a clean-up.
- [Every action now waits for the network] → The trial measures it. The region is chosen near the server; the editor does not wait for log entries longer than 2 seconds.
- [An owner check is forgotten] → One place for all routes, closed by default, and the test over all routes.
- [A fault in the sign-in library] → Exact version, updated on purpose; no passwords are held.
- [Entries waiting to be stored are lost if the server stops during an interruption] → 30 seconds at most, and the same as losing power with files. Accepted.
- [`localhost` cookies are shared by all ports] → The cookie's name is the app's own. This applies only while developing.
- [Hosted test rounds made before this change] → They stay as files in `attempts-hosted/`, and hosted mode no longer lists them. A 60-minute practice round is better played either before group 4 or after this change.

## Migration Plan

Hosted mode changes over in one step, task 4.4. Before it, `PgStore` is used only by tests. Between group 4 and group 6 the page has no way to sign in, so a hosted round can be played only over the API. Going back means going back to the commit before it; the files of earlier test rounds are not touched. Local mode reads and writes the same files as before in every commit.

# Tasks

`npm test` needs neither a network nor a database: `PgStore` and the sign-in run on PGlite. Tests against Neon run only with `NEON_LIVE_TEST=1`, in a schema of their own that they remove.

## 1. Trial (stop here if it fails)

- [x] 1.1 Needs the user: create a Neon project (free plan, no card) and a GitHub OAuth app with the callback address from `design.md` decision 5, and put `DATABASE_URL` and the two GitHub values in `.env`. Verify that each is found and none is printed.
- [x] 1.2 Write a throwaway server and page for the sign-in. Verify with the user, who signs in themself: GitHub works at `http://localhost:5173`, a second sign-in opens the same account, cancelling gives a message, GitHub asks for no repositories, and no access key is in the database.
- [x] 1.3 Measure against Neon: a query, 100 log entries in order, a round's starting files, and the first query after it slept. Verify that a query takes under 150 ms and waking under 3 s.
- [x] 1.4 Run the sign-in library's tables and a session on PGlite. Verify in a test that a session made there is accepted and a changed cookie is not.
- [x] 1.5 Write the results into `design.md`, and decide with the user whether to go on. Remove the script, its page and its tables.

## 2. A store in Postgres

- [x] 2.1 Turn the tests of `FsStore` into contract tests for any `Store`, and add order of events, two updates at once and unknown ids. Verify that `FsStore` passes.
- [x] 2.2 Move the outputs and results of test runs behind `Store`, and add `unfinished` and `listFor`. Verify that local rounds write the same files as before, and that no other file reads `meta/runs`.
- [x] 2.3 Write the numbered SQL files and what applies them. Verify that a second run changes nothing, a failing file leaves nothing behind, and a wrong number is reported.
- [x] 2.4 Write `PgStore`. Verify that it passes the contract tests on PGlite and on Neon.
- [x] 2.5 Handle an absent database as in decision 8. Verify with a connection that fails for 5 and for 60 seconds: order kept, nothing reported as done that is not, no address in any message, and no query while idle.

## 3. The disk as a working copy

- [x] 3.1 Store the starting files with a new round, and make `baseline/` from them. Verify that links and file rights are the same after a round trip, and that a hostile archive is refused.
- [x] 3.2 Make `workspace/` again as in decision 4. Verify for a finished, a staged and an open round that files, report and replay are the same as before the folders were deleted.
- [x] 3.3 Bring an open round's files from the sandbox after that, with the notice when it is gone. Verify with the stand-in, and once live with an edit made in the terminal.
- [x] 3.4 Keep the installation's name in the database, and leave out the terminal's raw output in hosted mode. Verify that a server with an empty disk keeps its open rounds' sandboxes, and that printed text is in no table.

## 4. Sign-in and private rounds

- [x] 4.1 Read and check the hosted settings at the start. Verify the "Clear start" scenarios, and that local mode with all of them set loads and contacts nothing.
- [x] 4.2 Add the sign-in as in decision 5. Verify on PGlite with a scripted stand-in for GitHub: first sign-in, second sign-in, unconfirmed address, cancelled, signed out, and that no access key or picture is stored.
- [x] 4.3 Add the gate and the check of the owner, for the routes and the terminal. Verify with the test over all routes, a request from another website, and a stranger's terminal.
- [x] 4.4 Change hosted mode over to `PgStore` and accounts, with the owner on every round. Verify that a round is played over the API by one account and does not exist for another, and that a round that cannot be stored leaves no sandbox.

## 5. AI keys for each account

- [x] 5.1 Store and read keys encrypted. Verify a round trip, a row copied to another account and to another provider, a changed secret, and that no key is in the database as text.
- [x] 5.2 Ask for the assistant by owner, in the turn, the narrative, the settings and the templates. Verify that a key in `.env` is not used in hosted mode, two accounts at once each use their own, errors contain no key, and that the assistant's tests for local mode pass unchanged.

## 6. The page

- [x] 6.1 Add the sign-in screen, the account menu and signing in again during a round. Verify in the browser that a private address is opened after the sign-in, and that unsaved text survives.
- [x] 6.2 Add `GET /api/attempts` and "My rounds". Verify the `round-history` scenarios, and that the answer for an open round names no bug, hidden test or locked stage.
- [x] 6.3 Check both screens in light and dark, at 390, 913 and 1400 pixels, and with the keyboard alone. Verify that nothing scrolls sideways and that local mode shows neither.

## 7. Whole round and documents

- [x] 7.1 Play one short Express round and Maze Solver up to stage 2 in hosted mode in the browser. Halfway, stop the server, delete its working copies and start it again. Verify the files, the report, the replay, the list, and that no sandbox is left.
- [x] 7.2 Run the checks of `PLAN.md` section 14 for sandbox and integrity in hosted mode, with a second account as the attacker. Verify that all pass.
- [x] 7.3 Describe accounts, the settings, what is stored where and how to set it up in `README.md` and `.env.example`. Update `PLAN.md` sections 1, 4, 7 and 12 (no file store, Better Auth instead of Clerk, measured size and time). Verify the commands as written.
- [x] 7.4 Run `npm test` with Docker running, the live tests, both type checks and `openspec validate accounts-and-database --strict`. Verify all pass, and that a local round plays as before without signing in.

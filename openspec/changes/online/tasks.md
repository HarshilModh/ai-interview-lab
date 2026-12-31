# Tasks

`npm test` needs no network. Tests against real services run only when asked for with their variables. "Owner" marks steps only the owner can do: accounts, keys, terms and payments.

## 1. Trial (stop here if it fails)

- [x] 1.1 Owner: decide about E2B's terms, which ask for written permission before other people use its sandboxes. Decided on 30 December 2026: not asked for now, and the site is still meant for everyone. Verify: the decision and its risk are in `docs/findings/terms.md`, and the owner confirms it again before opening (part of 7.4).
- [x] 1.2 Owner: look up in the AWS console which plan the account has and when the credit ends, and sign in to AWS on this computer. Verify: `aws sts get-caller-identity` works, and plan, amount and day are in `design.md`.
- [x] 1.3 Owner: put the throwaway server behind CloudFront with `deploy/trial/README.md`; I run the checks or read their output. Verify: a WebSocket stays open for 15 quiet minutes with pings, a stream with 100 silent seconds arrives, `Host` and the visitor's address arrive, and no port answers on the server's own address.
- [x] 1.4 Measure from that server to Neon and E2B. Ohio was tried first and is far inside both limits, so no other region was measured. Verify: a key in the terminal answers in under 150 ms and a query in under 50 ms in the chosen region.
- [x] 1.5 Write the results into `design.md`, remove everything made for the trial (the owner at AWS, I the folder `deploy/trial`), and decide with the owner whether to go on.

## 2. A version that can run anywhere

- [x] 2.1 Serve the built page and `site/` from the server in hosted mode. Verify in tests: the app, the landing page and hashed files are served; project files, encoded paths and links out are not.
- [x] 2.2 `PUBLIC_SERVICE` and the address the server listens on. Verify in tests: only hosted mode with an `https` address listens on all interfaces; local mode ignores the setting.
- [x] 2.3 Security headers. Verify in a test, and in the browser on the build: editor, terminal, replay and both themes work without a refused resource.
- [x] 2.4 Signs of life on streams and terminals. Verify in tests with a fake clock: a comment after 15 silent seconds, a ping every 30, early errors still JSON, and a sandbox still pauses after 10 idle minutes.
- [x] 2.5 Orderly stop. Verify in a test: entries waiting for a slow database are stored, a test run is reported as interrupted, and the page connects again by itself.
- [x] 2.6 Container image for arm64, not run as root. Verify: a round in hosted mode runs from the container on this computer, and the image holds no `.env` and no rounds.
- [ ] 2.7 Workflow for `main`: type checks and tests. It ran for pull requests until 31 December 2026, and is a part of deploying since then. Verify: it passes on this change, and a version with a broken test does not go online.

## 3. Limits

- [x] 3.1 Table `daily_use` and the settings of design decision 5; the server accepts a newer structure. Verify in tests: wrong values stop the start with the setting's name, and an older server starts on the newer tables.
- [x] 3.2 Rounds per day and open rounds. Verify in tests: ten starts at once give one round, a failed start is not counted, and midnight in UTC opens the next day.
- [x] 3.3 Sandbox time per round and for everybody. Verify in tests: an open round goes on when the day is used up, a round over its hours can be finished and scored, and both hold after a restart.
- [x] 3.4 Stored data per round. Verify in a test: saving random files of 1 MB stops growing the database at the limit, and the round is scored; page and report say what is missing.
- [x] 3.5 Requests per minute. Verify in tests: a flood is refused with the time to wait, an address is never stored, and a recorded busy round passes.
- [x] 3.6 Messages on the start screen and in the round, each with the time when it goes on. Verify in the browser in both themes and at a small width.

## 4. The end of the credit

- [x] 4.1 `ROUNDS_UNTIL`, the last day on which rounds can start, and what the start screen says before and after it. Verify in tests with the day before, the day itself and the day after: rounds that are open go on, reports and replays open, and a wrong value stops the start. Verify the messages in the browser in both themes and at a small width.
- [x] 4.2 Describe the setting, and what the owner can do when the credit ends, in `README.md` and `.env.example`.

## 5. Deleting, terms and privacy

- [x] 5.1 Delete an ended round from My rounds. Verify in tests: no row, file or sandbox is left, somebody else's round gives the usual 404, and the day's count stays.
- [x] 5.2 Delete an account. Verify in tests: with an open round and a running test, nothing of the person is left in any table, a second browser is signed out, and a new account on the same day has no new rounds.
- [x] 5.3 The questions before deleting, by keyboard too. Verify in the browser in both themes.
- [x] 5.4 Opening and closing sign-ups. Verify in tests: closed, a new person gets the message and no row, and an existing one signs in.
- [x] 5.5 Draft `/terms` and `/privacy`, linked from the sign-in screen and the landing page. Verify: a test fails when a table or column is missing from the list the policy is written from.
- [x] 5.6 Owner: read both texts, and decide the contact address and the lowest age. Verify: both are in the texts, and nothing is left open in them.

## 6. Online, with closed sign-ups

- [x] 6.1 Guide for making the parts by hand in the AWS console (network, server, CloudFront, secrets, log, alarms, the role for the workflow), in place of a CloudFormation template, by the owner's decision. The rules to paste are in `deploy/aws/`. Verify: every part and setting is named, and the owner sees the list of parts and the cost before anything is created.
- [x] 6.2 Script on the server that changes the version and goes back by itself. Verify on this computer with a broken image: the old one answers again within two minutes.
- [x] 6.3 `npm run secrets:hosted`. Owner: create a Neon project and a GitHub sign-in for the public address, and run the command. For the subdomain, add the two records at the domain's provider. Verify: all names are there, no value was printed, and the certificate is issued.
- [ ] 6.4 The owner makes the parts by the guide, and the workflow deploys. Verify: the public address shows the landing page, and the owner signs in and plays a short round to its report.
- [ ] 6.5 Alarms and `npm run service:status`. Verify: stopping the app sends the owner an email within 10 minutes, and the numbers match the database.
- [ ] 6.6 `docs/hosting.md`: deploy, go back, change a limit, change a secret, move to another host, remove everything. Verify: deploying and going back were done by following it.

## 7. Checks, then open

- [ ] 7.1 As a stranger, from outside: every port, project files, other hosts, foreign websites, every route without a sign-in and with a second account, and the integrity checks of `PLAN.md` section 14 at the public address. Verify: nothing is reached; findings are fixed and tested.
- [ ] 7.2 Deploy during a round with the terminal in use. Verify: it goes on within two minutes, the log has no gap, and the report and replay show one round.
- [ ] 7.3 Six short rounds at once, without playing a full hour. Verify: typing stays under 150 ms, memory stays under 1.5 GB, limits hold, no sandbox is left, and the cost is noted in `PLAN.md`.
- [ ] 7.4 Owner: open sign-ups, knowing that E2B's permission was not asked for. Done on 31 December 2026, without a spending limit at E2B by the owner's decision; that account has no payment card. Verify: a person who has never used it signs in and plays without help.
- [x] 7.5 Landing page with a way into the app, and `README.md`, `PLAN.md` sections 1, 4, 11, 12 and 14, and the project context in `openspec/config.yaml`. Verify: they describe what is online, and "a few testers first" is replaced by the owner's decision.

## Workflow follow-up

- Archive `cloud-sandbox` (after its open 60-minute round, 6.5) and `accounts-and-database` before this change.

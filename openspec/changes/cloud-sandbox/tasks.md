# Tasks

Tests that use E2B run only with `E2B_LIVE_TEST=1` and a key, and each removes what it starts. Everything else is tested with a scripted stand-in for the cloud service, so `npm test` needs neither key nor network.

## 1. Trial (stop here if it fails)

- [x] 1.1 Needs the user: use an E2B account without a payment card (a spending limit is set before a card is ever added), and put `E2B_API_KEY` in `.env`. Verify that the key is found and never printed.
- [x] 1.2 Write a throwaway script that builds one image with all tools and the packages of one Express, one Django and one Spring Boot version, and starts it as an unprivileged user. Verify that the three test suites pass in it, and record build, start and test times.
- [x] 1.3 Check the terminal: typing delay, Ctrl+C, resize, colours, command markers, a dropped connection. Verify that an echoed key takes under 150 ms.
- [x] 1.4 Check the isolation: internet off by name and by address, public address closed, no `sudo`, packages not writable, no token readable in the environment, files or processes. Verify each with a recorded command and answer.
- [x] 1.5 Check pausing with a shell and a running service open, and past one hour of running. Verify that both continue and note how long it takes.
- [x] 1.6 Write the results and the credit used into `design.md`, and decide with the user whether to go on. Remove the script and everything it created in the account.

## 2. A sandbox interface that fits both

- [x] 2.1 Replace `shell()` with `openShell()` and move `node-pty` into `DockerSandbox`. Verify that the terminal integration tests pass unchanged.
- [x] 2.2 Let `available()` say what to do, and use it in the health answer, the terminal, the runner and the blocking notice. Verify that the Docker messages are the same as before and that none is left in shared code.
- [x] 2.3 Add `push` and `pull`, which do nothing for Docker, and call them at the moments in decision 3. Verify with a recording stand-in that each moment calls them in the right order, and that a failure stops the action with a reason.
- [x] 2.4 Give `cleanupOrphans` the attempts to keep, and add the two modes of decision 0 with `npm run dev:hosted` and `attempts-hosted/` ignored by git. Verify the `run-mode` scenarios: local mode with an E2B key set contacts and loads nothing of E2B, a mistyped mode does not start, each mode lists only its own rounds, and hosted mode offers no CLI sign-in and listens only on this computer.

## 3. Files in step

- [x] 3.1 Write the listing program and the comparison with the last list. Verify with unit tests for edit, add, delete, rename, link, change of type, and hidden folders.
- [x] 3.2 Write the unpacking with the rules and limits of decision 4. Verify with hostile archives: `..`, absolute paths, links to outside, files under a link, entries not asked for, too large, too many. Nothing may appear outside the workspace.
- [x] 3.3 Order the calls for one attempt and share waiting ones. Verify with tests of a save during a pull, two reads at once, and a lost connection half way.

## 4. Rounds in the cloud

- [x] 4.1 Add `npm run setup:hosted`, which builds the missing images by name. Verify that a second run builds nothing, a changed package file gives one new image, only package files are sent, and in every image the candidate cannot become root.
- [x] 4.2 Write `E2BSandbox`: start, status, recovery, stop and scored runs. Verify with the live tests that a round of each language starts, is scored like a local one, and leaves nothing running.
- [x] 4.3 Connect the terminal, with reconnection and the markers missed meanwhile. Verify the `terminal` scenarios with the stand-in, and typing, Ctrl+C, resize and a running service with the live tests.
- [x] 4.4 Use `E2BSandbox` in hosted mode and add its settings to `.env.example`. Verify that hosted mode starts with Docker stopped, and that a missing or refused key gives the right message.

## 5. Pausing, restarts and limits

- [x] 5.1 Pause when unused, extend while used, and pause and continue before the hour ends, with the message on the page. Verify with a fake clock, then live with shortened times.
- [x] 5.2 Keep and continue sandboxes of open rounds at start, and remove only this installation's others. Verify by stopping the server right after a terminal edit, and with two installation IDs.
- [x] 5.3 Limit sandboxes, keep a place for scored runs, let the final run wait, and report used-up credit. Verify with the stand-in that a refused start leaves no attempt.
- [x] 5.4 Record `cloudUsage`. Verify that paused time is not counted, that no response shows it, and that reports of stored attempts are unchanged.

## 6. Whole round and documents

- [x] 6.1 Play short Express, Django and Spring Boot rounds, and Maze Solver up to stage 2, in hosted mode in the browser with Docker stopped: edits in the editor and the terminal, a running service, test runs, a pause and a finish. Verify the report, the replay and that no sandbox is left in the account.
- [x] 6.2 Run the checks of `PLAN.md` section 14 for sandbox and integrity in the cloud. Verify that all pass, including a test edited to always pass and a program that keeps writing a fake result file.
- [x] 6.3 Describe the two modes in `README.md`, with what hosted mode sends to E2B and what it costs. Update `PLAN.md` sections 4, 5 and 12 with the measured cost of a round. Verify the commands as written.
- [x] 6.4 Run `npm test` with Docker running, the live tests, both type checks and `openspec validate cloud-sandbox --strict`. Verify all pass, and that a local round plays as before.
- [ ] 6.5 The owner plays one full 60-minute hosted round as practice. Verify the refresh after 50 minutes, the report, and that no sandbox is left in the account.

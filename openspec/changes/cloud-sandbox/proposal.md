# Proposal

## Why

Rehearse only works for people who install Docker and run the project themselves. A hosted version needs each round's code to run somewhere other than the candidate's computer, safely enough for strangers' code. This is the hardest part of the hosted phase, so it comes first (`PLAN.md` sections 5 and 12, piece 1 of 4).

## What Changes

- The app gets **two whole modes**, and no setting mixes them:
  - **Local** (`npm run dev`, the default): Docker and files on the user's computer, as today. It never contacts E2B, even when a key is present.
  - **Hosted**: rounds run in **cloud sandboxes** (E2B: one small virtual machine per round). Docker is not used.
- Hosted mode is built up piece by piece: this change gives it its sandbox, the next one its accounts and database, and the one after puts it online. Until then only its developer starts it, with `npm run dev:hosted`, to build and test it. It accepts connections only from that computer.
- The editor, the file tree, the assistant and the score see the same files as the terminal, although the files are on another machine.
- A round survives the free plan's one-hour limit, a lost connection and a server restart, without losing files.
- An unused sandbox is paused, so it costs nothing. The number of sandboxes running at once is limited, and the sandbox time each round used is recorded.
- `npm run setup:hosted` prepares the cloud images. Docker is not needed for it.
- It is built and tested on E2B's free credit, with no payment card on the account. The credit expires on 1 February 2027, so the live checks are finished before then.

The first task group is a trial. If it shows that E2B cannot do what a round needs, the change stops there and the service is chosen again.

Out of scope, each a later piece of the hosted phase: accounts and a database, putting the app online, limits per user, payments, and an AI key supplied by the service. Also out of scope: checking all 16 challenge versions in the cloud (one per language is enough, because the tests are the same), import mode, and any change to scoring or to how the assistant answers.

## Capabilities

### New Capabilities

- `run-mode`: the two modes, what each uses, and that they share nothing.

### Modified Capabilities

- `sandbox`: files kept in step with a cloud sandbox; pausing, limits and recorded use; what the cloud machine may hold and reach; messages that fit the mode.
- `terminal`: a terminal survives a pause or a dropped connection of its sandbox.

## Impact

- **Server:** `Sandbox` gets an operation that opens a shell, replacing the command line it returns today, and two that bring files in step. `terminal.ts`, `runner.ts`, `attempts.ts`, `finish.ts`, `app.ts`, `health.ts` and the assistant's turn use them. A new `E2BSandbox` sits beside `DockerSandbox`.
- **Dependency:** the `e2b` package (MIT), loaded only in hosted mode. It needs Node 22.19 or newer.
- **Configuration:** `REHEARSE_MODE`, set by the start command; `E2B_API_KEY` and `CLOUD_MAX_SANDBOXES`, read only in hosted mode.
- **Privacy:** in hosted mode the round's repository, with the candidate's changes, is sent to E2B. Answers, session logs, AI keys and account details are not.
- **Web app:** the blocking notice names what is wrong with the mode's sandbox, and a short message shows while a sandbox pauses.
- **Money:** nothing is charged. When the credit runs out, E2B blocks an account that has no payment method.
- **User steps:** create the E2B account and put its key in `.env`.

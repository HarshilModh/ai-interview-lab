# Design

## Context

Motivation is in `proposal.md`. Today `DockerSandbox` mounts `attempts/<id>/workspace` into a container, so the editor, the terminal, the assistant and the score share one folder. About 20 server files read or write that folder with ordinary file calls. The terminal starts `docker exec` through `node-pty`, and scored runs mount a staging copy in a fresh container.

E2B's documentation, read on 28 December 2026. The trial's measurements are below.

| Topic | What it says |
|---|---|
| Isolation | One Firecracker virtual machine with its own kernel per sandbox |
| Free plan | $100 once, which expires (this account: $97.85, until 1 February 2027); 10 sandboxes at once; 1 hour of running without a pause; no payment card. When the credit ends, an account without a payment method is blocked |
| Price | $0.0504 per vCPU hour and $0.0162 per GiB hour: about $0.13 an hour with 2 vCPU and 2 GiB |
| Pause | Keeps files, memory and programs; about 4 s per GiB to pause and 1 s to continue; free while paused; restarts the 1-hour clock |
| Terminal | Create, type, resize, disconnect, connect again |
| Network | Internet access can be turned off. A blocked connection may look open from inside, but nothing arrives |
| Public address | Every sandbox has one; access to it can be restricted |
| Images | Built by E2B from Debian or Ubuntu bases, or from a Dockerfile; a name can be looked up |

## Goals / Non-Goals

**Goals:** a complete round in the cloud that feels like a local one; Docker rounds unchanged; no charge; costs measured, so later pieces are planned with real numbers; the service replaceable.

**Non-Goals:** the app online, accounts, limits per user, several servers, live file watching, a cloud version of `verify-challenges`.

## Decisions

### 0. One switch for everything
`REHEARSE_MODE` is `local` (default) or `hosted`. `npm run dev` sets `local` and `npm run dev:hosted` sets `hosted`, so a line in `.env` cannot change what the normal command does. Both go through `scripts/dev.mjs`, because setting a variable in front of a command does not work on Windows. One function in `services.ts` builds the set of services for a mode, and it is the only place that asks for the mode:

| | Local | Hosted |
|---|---|---|
| Code runs in | Docker | E2B |
| Rounds are stored in | `attempts/` | `attempts-hosted/` for now; Postgres and object storage with piece 2 |
| AI | The user's key, or their own CLI sign-in | API keys only; each user's own, stored with their account, with piece 2 |
| Who can connect | This computer | This computer for now; everyone after sign-in, with piece 3 |

There is no separate setting for the sandbox or the store, so no mix can be configured. The E2B library is imported inside the hosted branch.

Somebody has to run hosted mode before it is online, to build and test it. That is what `npm run dev:hosted` is for: a rehearsal of the server on the developer's computer, not a way to play. Alternative: put the server online first. It would have to be protected without accounts, and every try would need a deployment.

### 1. A trial first, with a stop
Group 1 is a throwaway script against a real account that answers, with measurements: do typing and output feel immediate (under 150 ms for an echoed key), does the image build, is the internet off, is the public address closed, can the candidate find a token, do a shell and a running service survive pause and continue, how long does each step take, and how fast are the tests of one Express, one Django and one Spring Boot version. The results go into the table above.

If the terminal, the isolation or the pause fails, the change stops and the service is chosen again. The rest of the design avoids E2B's names outside one file, so a change of service replaces that file.

**Results, 28 December 2026** (2 vCPU, 2 GiB; one image with all tools and the packages of the three Movie Watchlist versions):

| Checked | Result |
|---|---|
| Key to echo | median 83 ms on one ordered stream, 94 ms with a call per key; p90 under 120 ms |
| Terminal | Colours, Ctrl+C, resize and command markers work. Fast typing arrives in order |
| Dropped connection | The same shell answers. Output printed during the gap is lost, so an end marker can be lost too (decision 6) |
| Start; upload; read the report | about 1-1.5 s; 0.7-1.1 s; 0.3 s |
| First test run in a fresh sandbox | Django 3-6 s, Express 5-9 s, Spring Boot 13-17 s; all 34 tests of each pass |
| Pause and continue | 0.5 s each; the shell, its variables and a running service continue |
| Past one hour | Paused and continued after 50 minutes; at 64 minutes the same shell and service answered |
| Image build | 95 s, on E2B's side |
| Internet | Off by name, by address, for UDP and TLS, also after a pause. A TCP connection seems to open, but nothing arrives |
| Public address | Refused without the server's token, also after a pause |
| Tokens | None readable. The machine shows its own ID, the image's ID and a hash of its access token |
| Becoming root | **Possible in an image as E2B finishes it**: `root` and `user` have empty passwords and `user` has `sudo`. Closed by decision 7 and checked again |
| Memory and processes | A 3 GB allocation and 700 processes are stopped; the machine still answers |
| The Dockerfile | Cannot be reused: builds with two stages are refused (decision 8) |

### 2. The server keeps a copy of the workspace
`attempts/<id>/workspace` stays the only folder the server reads. In a cloud round it is a copy, kept in step with `/workspace` in the sandbox. Editor, tree, assistant tools, staging, diffs, reports and replay do not change.

Alternative: send every file operation to the sandbox. That makes some 20 files asynchronous, puts a network round trip into every read of the assistant and the score, and leaves nothing to read when a sandbox is lost.

### 3. Two operations bring files in step
`Sandbox` gains:

- `push(attemptId, changes)`: put these files into the sandbox, or delete them there. Called when a file is saved and when a stage unlocks. A save goes to the sandbox before it is written to the copy, so a save that fails has changed nothing here and can be repeated.
- `pull(attemptId)`: bring the sandbox's changes into the copy. Called when a terminal command ends (before the browser is told to refresh), before the tree or a file is read, before the stale-save check, before a scored run, before the assistant reads, and before finish and end. Not before a pause: a paused sandbox keeps its files, and the next read continues it.

A failure refuses the action with the reason. Two moments have nobody to refuse:

- Time runs out: the attempt is frozen, its sandbox is kept, and the final run waits until the files are here. It is tried again with each status request, like a final run with the engine stopped. If the files can never be taken, because they are over a limit of decision 4, waiting would not help, and the candidate can no longer delete anything. Then the round is scored with the files as last brought in step, and the report says so.
- A stage unlocks: the run counts, and the next request adds the stage's files again.

Ending a round without finishing is refused too, because its report shows the final files. A sandbox that no longer exists has nothing to bring, so a lost one does not block it.

For Docker both do nothing. For the cloud, `pull` runs a small program from the image (`sandbox/lab-files.mjs`) that lists path, type, size, SHA-256 and the permission to execute of every file outside the hidden folders. It compares the list with that of the last pull and fetches only what differs, as one archive. Where the last state is not certain (the server has just started, a push or a write may have failed), it compares with the copy itself, so nothing has to be stored for a restart. The copy is changed only when everything has arrived and was checked.

Everything that touches the files of one attempt waits in one line: pulls, a save as a whole (pull, check, push, write), the files of a stage, and the removal of the sandbox. A read asked for while another one waits shares it. A read that has already begun is not shared, because it may have looked before the change.

A save whose answer was lost may have arrived. The next pull brings it here, and saving the same text again is not a conflict.

E2B can also report changes as they happen. Its documentation warns that such events come late and may be missed for new nested folders, so they could only be an addition. A listing is always complete.

A change made by a program still running, such as a watcher that writes files, is seen at the next read. In a local round it is seen at the same moments, because the browser asks then.

If the same file changed on both sides since the last pull, the save has already failed the stale-save check, so the candidate decides, as today.

### 4. Nothing from the sandbox is trusted
The candidate controls everything the listing and the archive contain. So the server:

- accepts only relative paths without `..`, not in hidden folders, and only files, folders and links;
- writes through `placeInWorkspace`, which never follows a link; links are stored as links and read through the existing path guard;
- unpacks the archive itself in memory, entry by entry, taking only paths it asked for. The archive is a plain sequence of header line and bytes, not compressed, so it cannot be larger inside than outside;
- takes a listing or an archive without its end marker for a lost connection, never for a smaller workspace;
- allows 10 MB per file, 50 MB and 5,000 files and folders per workspace. Above that `pull` fails with the limit's name, and the program does not read what is over it;
- refuses with a reason what a copy on another system could not keep: names that are not valid text or contain a backslash, and two names that differ only in capital letters or in how an accent is written.

Sockets, pipes and devices are left out of the list, because a running service may create them.

The way there uses the same format. The server puts one upload into a folder that belongs to root, where the candidate can neither change it nor put a link in its place. `lab-files.mjs unpack` then reads it as the candidate's user. So the server never writes in the workspace as root, and a link there leads nowhere the candidate could not go anyway. What comes back is sent as base64, because the service hands output over as text.

### 5. A scored run is a second sandbox
`runOnce` starts a sandbox from the same image, uploads the staging copy, runs the test command, downloads `/out` and removes the sandbox. This keeps today's rule that no program the candidate left running can touch a run. It has a lifetime of the test limit plus one minute, after which E2B removes it even if the server is gone. The report file is limited to 10 MB.

A run is slower than a local one, because a fresh machine loads each file it needs for the first time: Spring Boot took 13-17 s, and 9 s when repeated in the same machine. Neither 4 vCPU nor reading all packages while the image is built made it faster. This is accepted. The page already shows that a run is in progress.

### 6. The shell becomes an object
`shell()` returns a command line for `node-pty`, which only fits Docker. It is replaced by `openShell(attemptId, size)`, which gives an object with output, exit, write, resize and kill. `DockerSandbox` moves `node-pty` behind it. `E2BSandbox` uses E2B's terminal with one ordered input stream and connects again when a connection drops. Command markers, transcripts and limits stay in `terminal.ts`, for both.

E2B starts its own login shell, so the image's start file for the candidate's user loads `/etc/lab/bashrc`. It does so only in an interactive shell: E2B also runs plain commands through a login shell, and the trial showed the markers in their output.

Output printed while the connection is down is not sent again. So the shell numbers its markers and also adds each to a file. After a reconnection the server reads the file, passes on the ones it missed and, by the number, none twice. The page says that output is missing. What is typed meanwhile is kept (up to 64 KB) and sent once, in order. The server tries for a minute. A sandbox that is gone is told apart from one that does not answer, and the page offers a new one.

A connection that dies without a word is noticed by the library's own check, which asks once a minute. Keys pressed in that minute may be lost, and the notice says so.

### 7. The candidate's user and the machine's limits
The image has a user `sandbox` without `sudo`; E2B's default user is not used, because it is meant for installing tools. The packages belong to root and are not writable. A process limit of 512 is set for the user, by the file in `/etc/profile.d` that also sets `PATH` and loads `bashrc`.

E2B finishes every image with steps of its own, after ours: they empty the passwords of `root` and `user`, give `user` `sudo`, and let everyone write to `/usr/local` and a few files such as `/etc/inittab`. So the image has a start command, which runs as root after those steps and before the machine is stored: it locks both accounts, removes the `sudo` rules and every set-user-ID bit, takes back the write access everywhere, and stops the SSH and port-mapping services. E2B may change its steps, so `setup:hosted` tries to become root in every image it builds and removes one where that works. The live tests do the same. CPU and memory are the machine's: 2 vCPU and 2 GiB, like the container. A program that overloads the machine harms only its own round, which gets a new sandbox from the copy.

Internet access is off and the public address needs a token that only the server has.

### 8. Eight images, named by what is in them
The 16 versions use 8 sets of packages: one for the five Django versions, one for the five Spring Boot versions, one for Maze Solver and one for each of the five Express versions. An image is the tools plus one set, named `rehearse-<runtime>-<lock hash>-<tools hash>`. The second hash is computed from the description of the tools and the files of `sandbox/` that go in, so there is no version number to forget. Changed packages or tools therefore give a new name, and "is setup complete" is "does an image of that name exist that was built successfully", remembered while the server runs. Only a clear "not found" counts as missing. When E2B gives no answer, the start of the round is tried, so nobody is asked to run the setup again for a lost connection.

`npm run setup:hosted` builds the missing ones. Only the package files (`package.json`, lock files, `requirements.txt`, `pom.xml`) are sent to the build, never a solution folder. They are built on E2B's side because its machines are x86 and many developers' computers, including this one, are ARM.

`sandbox/Dockerfile` copies Java from a second base image, which E2B refuses. The cloud image is described separately, from the same Node base, with Java and Maven from their official downloads at exact versions and checksums. A test checks that both descriptions name the same versions, and both use the same `bashrc` and `lab-java-test`.

### 9. Pausing
The sandbox has a 15-minute lifetime that the server extends every 5 minutes while the round is used, and it pauses when the lifetime ends. The server pauses it itself after 10 minutes without use. So a crashed server costs at most 15 minutes. E2B deletes a paused sandbox after 7 days, and the round then goes on from the copy.

Use is anything that needs the sandbox: a file that is opened or saved, a key, output, a test run, a message to the assistant. The page's status checks are not use and never wake it, and neither does closing a terminal: its programs are ended with the next use. The page also reloads the files by itself when its window comes to the front. That brings changes from a running sandbox, but is no use either; otherwise switching windows would keep a sandbox running that nobody works in.

After 50 minutes of running, the server pauses and continues the sandbox at the first moment with no command in progress and nobody typing, and at 57 minutes in any case. This took about 1 second. The terminal shows "Refreshing the sandbox". The round's clock does not stop, which is a small unfairness of the free plan.

E2B accepts keys for a paused sandbox and loses them. So the server keeps what is typed before it pauses, and sends it once after the sandbox goes on. When it cannot go on, for example because all places are taken, the terminal says why and that the typed text was not sent. It is not sent later, when nobody remembers it.

E2B gives the same error for a paused and for a deleted sandbox, so the server asks for the state before it believes that one is gone.

### 10. After a restart
Each sandbox carries labels: the app, the installation, the server process, the attempt and its kind. The installation is a random ID in the folder of the hosted rounds. It is not kept beside the saved keys, because two copies of the project on one computer share those, and would remove each other's sandboxes.

At start the server lists the sandboxes of its own installation, keeps those of attempts that have not ended, and removes the others, except what it started itself meanwhile. `cleanupOrphans` gets the IDs to keep; Docker ignores them. Files are not brought here at that moment, because every read does it. The terminals of the earlier server cannot be opened again, so the programs left in them are ended with the first use.

If a sandbox is gone, a new one starts from the copy. At most the changes of a command that had not ended are lost.

### 11. Limits and recorded use
`CLOUD_MAX_SANDBOXES` (default 4, from 2 to 10) counts rounds and runs together. One place is never given to a round, so a full house cannot stop a round from being scored. A final run waits for a place instead of failing, before any other run. So does a paused round that is being finished. A paused sandbox needs no place.

E2B refuses a blocked account with "team is blocked". This comes from its public code; it was not seen, because that would need an account without credit. The candidate is told that the credit is used up.

The attempt record gains `cloudUsage`: seconds and vCPU and GiB of the round's sandbox and of its runs, without paused time. It is recorded while the sandbox runs, each time up to a moment that is kept, so nothing is counted twice, also after a crash. It is not shown to the candidate. It answers what a round costs, which later pieces need.

### 12. Messages
`available()` also returns what the user should do, written by the implementation, so "Docker is not running" no longer appears in shared code. A cloud answer is remembered for 30 seconds, so the page's status checks do not call E2B each time.

### 13. When it is not known whether a sandbox still exists
A sandbox that does not answer may hold the only copy of the last edits. So a new one is started only when E2B itself says that the old one is gone. If E2B cannot be asked, the action is refused with a reason and can be tried again.

E2B's list is not used for that: it showed a removed machine as running for up to 0.8 seconds, in 3 of 28 tries. A question about the machine itself was answered correctly every time.

## Risks / Trade-offs

- [Typing feels slow because each key crosses the internet twice] → Measured in the trial, with 150 ms as the limit.
- [The copy and the sandbox differ] → One place decides when to pull, failures are shown and never ignored, and tests cover edit, add, delete, rename, link, and change of type on both sides.
- [More calls to a remote machine make the page slower] → The listing is one call; calls in a row share a result. Target: under 300 ms for a refresh without changes.
- [The credit is used by a mistake] → No card on the account, a spending limit in E2B's console, tests that use E2B run only when asked for, lifetimes on every sandbox. Expected use for this change: under $5.
- [E2B's terms limit giving others access to the service] → Not relevant while only the owner plays. Must be asked before piece 3 opens it to others.
- [The code of a round is stored by another company] → Said in the README, and in the privacy policy of piece 3. Sandboxes are deleted at the end of a round.
- [E2B's library changes] → Exact version pinned, used in one file.

## Migration Plan

Local mode is the default, so existing installs notice nothing and need no setup. Hosted rounds have their own folder, so no stored attempt changes. Going back is not starting hosted mode.

## Open Questions

None that stop the work.

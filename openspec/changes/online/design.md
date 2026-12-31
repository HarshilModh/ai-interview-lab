# Design

## Context

Motivation is in `proposal.md`. What the code does today:

- The page is served by Vite's development server, which also serves `site/` at `/` and passes `/api` on. `config.host` is fixed to `127.0.0.1`. There is no production build of the whole.
- `services.ts` makes one `E2BSandbox` with the key from `.env`. `CLOUD_MAX_SANDBOXES` is the only limit. Each round records its sandbox seconds in `cloudUsage`.
- All tables refer to the round or the account with deletion passed on (`002-rounds.sql`, `004-ai-keys.sql`), but nothing deletes yet.
- The server does not handle being stopped: log entries waiting for the database would be lost.
- Test runs and assistant replies are streams. A run may be silent for up to 120 seconds (`testTimeoutMs`).
- Idle, the server uses 130 MB of memory.

Facts, read on the providers' own pages on 30 December 2026:

| | What it says | What it means here |
|---|---|---|
| E2B terms, "Prohibited Conduct" | No giving others access to the service, and no third-party applications that use it, without E2B's written permission | Covers other people playing. The owner knows this and decided on 30 December 2026 not to ask for now |
| E2B Hobby plan | $100 once, 10 sandboxes at once, no card. Without a card, an account is blocked when the credit ends. A monthly spending limit can be set. | The owner's credit ($97.85 on 28 December) ends on 1 February 2027 |
| AWS credit | Free Tier credit ends 6 months after the account was made. On the "Free plan" the account closes then, or when the credit is used up; on the "Paid plan" normal prices follow | The owner's account is on the Free plan with $200, until 30 June 2027 |
| AWS `t4g.small` (2 processors, 2 GB) | Free trial of 750 hours a month for every account until 31 December 2027 | The server costs nothing until then, about $12 a month afterwards |
| CloudFront | WebSockets work; closed after 10 minutes without data. Waits 30 seconds by default for the next part of an answer. Can reach a server that is closed to the internet ("VPC origin"). The plans with a fixed price are not for accounts on the Free Tier | Something must be sent regularly on every open connection |

The owner decided on 30 December 2026: the owner's E2B account for everybody; AWS, because of a $200 credit there; open to everyone from the first day; a free address, for which the owner then offered a domain they already have.

## Goals / Non-Goals

**Goals:** a stranger can cost at most a known amount; nothing on the server needs a backup, so it can move to another host in an hour; deploying needs no signing in to the server; every limit is tested without a network.

**Non-Goals:** more than one server, no interruption at all during a deploy, protection against a large attack, legal advice.

## Decisions

### 1. A trial first, with a stop
Group 1 puts a throwaway server behind CloudFront. It answers: do WebSockets, long streams and `Host` pass; is the server closed to the internet; how far are Neon and E2B from it. The change stops if the terminal is not usable (150 ms per key, the limit of `cloud-sandbox`).

**Results, 30 December 2026:**

| Checked | Result |
|---|---|
| Database's region | `us-east-2` (Ohio), so the server is tried there first |
| A round trip from the owner's computer to Neon | median 29 to 31 ms |
| A key from the owner's computer to a program in an E2B sandbox and back | median 87 ms, p90 94 ms; the way over AWS comes on top |
| The owner's AWS account | Free plan, $200 of credit, ends on 30 June 2027 |
| A key from the owner's computer over CloudFront and the server to an E2B sandbox and back | median 107 ms, p90 113 ms (limit 150) |
| A round trip from the server in Ohio to Neon | median 1.2 ms (limit 50) |
| 100 silent seconds in an answer | CloudFront gives up with 504 after 90 s; with a sign of life every 15 s the result arrives |
| 15 quiet minutes on a WebSocket | closed (1006); with a ping every 30 s it stays open |
| Address of the visitor | arrives. A made-up `X-Forwarded-For` is kept in front of the real one, so only `CloudFront-Viewer-Address` is trusted |
| The server's own address | no port answered (1 to 1024 and 3000 to 10000 tried) |
| Our image started by its full name | 0.9 s, 2 processors, 2 GB, no internet inside, not reachable from outside (403), no key inside |
| Name of a published image | starts with the E2B project's name, here the owner's user name, and everybody who uses it sees that. A project of its own for the service avoids it |

### 2. One small server at AWS
```
browser ── https ──> CloudFront ── private ──> t4g.small: one container ──> Neon, E2B, AI providers
```
- CloudFront gives the address (`https://d….cloudfront.net`), the certificate and basic protection. The name cannot be chosen, so the service gets a subdomain of a domain the owner already has. That costs nothing more: AWS gives the certificate (it must be made in `us-east-1` for CloudFront), and the owner adds two records where the domain is managed, one to prove it is theirs and one that points to CloudFront. The site on the main domain is not touched. If the domain cannot be used, `PUBLIC_URL` is the `d….cloudfront.net` name.
- The server has a public address only to reach others. Its firewall lets nothing in except from CloudFront's private connection. No SSH; commands go through AWS Systems Manager.
- If a VPC origin does not work with a server that has a public address, the firewall admits CloudFront's published address range, and the server checks a secret header that CloudFront adds.
- Processor credits are set to "standard", so that heavy use makes the server slower and not more expensive.
- The owner makes the parts by hand in the AWS console, as in the trial, and not with a CloudFormation template (their decision, 30 December 2026). `docs/hosting.md` names every part and setting, and the order for removing them. The rules and scripts to paste are in `deploy/`.

Cost a month: public address $3.65, disk of 20 GB $1.60, traffic and logs inside the free amounts. About $5 to $6, from the credit.

**When the credit ends:** six months cost about $32 of the $200, so the day counts and not the amount. The account is on the Free plan: nothing is billed, but on 30 June 2027 it closes, and the service with it, unless the owner changes to the Paid plan and then pays these $5 to $6 a month. This is decided by 1 June 2027. Because the server holds nothing, the same container can move to a free host such as Render (no card; sleeps after 15 minutes without use). `docs/hosting.md` describes that move. AWS emails the owner at $5 above the credit, and the day is written in that file.

Alternatives: ECS Express Mode needs a load balancer, which alone costs more than all of this. App Runner takes no new customers. Lambda and Amplify do not fit a server that keeps terminals open. Render free needs no card, but the first visitor waits a minute.

### 3. The server serves the page
`vite build` makes the page; Express serves `web/dist` at `/app/` and `site/` at `/`, only in hosted mode with a build present. Development stays with Vite. Only these two folders are served.

- `PUBLIC_SERVICE=on` makes the server listen on all interfaces. It requires hosted mode and an `https` `PUBLIC_URL`. Any other start listens on `127.0.0.1`.
- Headers: a content policy that allows only the own address (Monaco needs `blob:` workers and inline styles), no framing, `nosniff`, HSTS, a strict referrer policy.
- Files with a hash in the name are cached for a year, everything else is asked for again. `/api` is never cached.
- Streams send a comment every 15 seconds, the terminal a ping every 30. The first comment comes only after 15 seconds, so that early errors stay normal JSON answers.
- The ping is not use: the pause after 10 idle minutes stays.
- The narrative is one JSON answer that can take 2 minutes. While it is written, the server sends spaces, which JSON allows before a value. An error after that arrives as `failed` in the answer, because the status is already sent.
- Asked to stop (`SIGTERM`), the server takes nothing new, closes the terminals with code 1012, waits for tests and replies that run, interrupts them after 30 seconds, stores what waits for the database, and ends within 40. An interrupted final run is done again by the next start.
- The page connects a closed terminal again by itself, for up to 5 minutes. It gets a new shell in the same sandbox: files stay, a program that ran in the old shell is ended.

### 4. Who pays: the owner's E2B account
Every round runs on the one E2B key of the service, as it does today. The owner decided this on 30 December 2026, in place of the earlier plan that people bring their own E2B key once the credit has ended. A person needs a GitHub account and nothing else; an own AI key is only for the assistant.

- The account has no payment card, so E2B cannot bill it. When the credit ends on 1 February 2027, E2B starts no more sandboxes.
- `ROUNDS_UNTIL` is the last day on which rounds can start, so that nobody's round is cut off by that. Without the setting there is no last day; online it is 2027-01-31. The start screen says the day two weeks before, and after it that no new rounds can start for now. Accounts, reports and replays stay.
- To go on after that day, the owner adds a card at E2B with a monthly spending limit and moves or removes the day. At the limit of decision 5, 20 hours a day, that is at most about $80 a month; a one-hour round is about $0.14. This is decided before 31 January 2027.

Alternative: each person's own E2B key. It costs the owner nothing, but every visitor would first have to make an E2B account, and it needs one sandbox service per person, published images and handling of keys that stop working.

### 5. Limits
| Setting | Default | |
|---|---|---|
| `LIMIT_ROUNDS_PER_DAY` | 2 | per person |
| `LIMIT_OPEN_ROUNDS` | 1 | per person |
| `LIMIT_ROUND_HOURS` | 3 | sandbox time per round |
| `LIMIT_SERVICE_HOURS_PER_DAY` | 20 | everybody together, about $2.70 a day |
| `ROUNDS_UNTIL` | 2027-01-31 online | last day on which rounds can start (decision 4) |
| `LIMIT_ROUND_STORAGE_MB` | 20 | compressed, per round; a normal round takes 0.08 |
| `CLOUD_MAX_SANDBOXES` | 10 online | exists; about 5 to 8 rounds at once |
| `SIGN_UPS` | closed | `open` lets new people in |

- A day is a day in UTC; the page shows the time in the person's own zone.
- The settings are read once, at the start, and a wrong value stops the start. Each one comes with the group that needs it: `ROUNDS_UNTIL` with group 4, `SIGN_UPS` with group 5.
- `daily_use` holds day, person, rounds started and seconds. Seconds are only in the row of everybody, because no limit uses them per person: the time of a round is in its own record. The person is an HMAC of their GitHub ID, so the row says nothing by itself, survives deleting an account and is removed after two days. The shared total is one more row.
- A start takes a lock per person in the database, checks, counts, and gives the count back if the sandbox does not start. Limits therefore hold for requests at the same moment and after a restart.
- Seconds are added where `cloudUsage` is stored, in the same transaction.
- At 20 hours a day the credit lasts for 36 full days, so it covers the time until 1 February. A monthly spending limit in E2B's console is the last stop, in case our own counting is wrong.
- When a round has used its hours, its terminals close with a message, the last files are brought to the server and a version of each goes into the log, and its sandbox is removed. The time is told every five minutes and when a sandbox pauses or stops, so a round can run a few minutes longer. Files can be read and saved on the server's copy, and the final run has a sandbox of its own.
- Of the storage limit, versions of files may take three quarters, so that the log always has room. At the end of the limit, terminal commands, opened files, pastes and saves are no longer logged either. What scoring needs is always stored.
- Requests per minute are counted in memory: 600 per person, 60 per network address without a sign-in. CloudFront passes the visitor's address in a header that the server trusts only in public mode.

One person can make several GitHub accounts. The shared limit is the answer to that; more checks would need more data about people.

### 6. Deleting
- A round: first closed for new work, then its sandbox is removed, then the row, which takes everything else with it, then the working copy. What is still in the round's queue is dropped.
- An account: the same for all its rounds, then the account's row with keys and sign-ins.
- If E2B does not answer, deleting goes on; the sandbox's ID is kept without a name and tried again, and it ends by its own lifetime at the latest.
- The signed cookie that saves queries for 5 minutes would let a deleted account look signed in. Deleting is remembered in memory for that time.
- The confirmation asks to type the word "delete". Neon keeps a history of up to 6 hours, which the policy names.

### 7. Stopping and starting
On `SIGTERM`: refuse new work, say goodbye to open terminals with a reason that makes the page connect again, wait up to 40 seconds for running saves and for the queues of the log, then stop. Test runs that cannot finish are reported as interrupted and are not counted. Start already re-arms deadlines.

A deploy stops the old container before starting the new one, because two servers would both keep timers. That is an interruption of under a minute; the page shows "connecting again".

### 8. Deploying
- Every change of `main` goes online by itself (decided on 31 December 2026). GitHub Actions runs the type checks and tests and builds the image at the same time. When both are fine, the image gets the tag `online`. Pull requests wait for nothing; the tests are run on the own computer before.
- The server asks GitHub's registry every minute for that tag and changes to a new version. This replaces the first plan, in which GitHub signed in to AWS and asked the server: an account on AWS's Free plan cannot have an identity provider. It is also the smaller risk, because nothing outside has rights at AWS.
- Each version is tried once. One that does not start, or that the owner took back, stays away until the next one, because every try interrupts people.
- After a change the workflow waits until the public address names the new commit. If it does not, GitHub sends the owner an email.
- On the server a script applies new tables, starts the new version, asks `/api/health/live` and goes back to the previous image if it does not answer in 90 seconds.
- Going back must work after new tables were added. So tables may only be extended, and the server accepts a structure that is newer than its own, instead of only the same.
- Secrets are in AWS's Parameter Store. The owner puts them there with `npm run secrets:hosted`, which reads a separate file, `.env.online`, and prints names only.
- The script is on the server and not in the image, and takes nothing but an image of this project by its digest. So GitHub cannot run other commands there, or change the script.
- The public service has its own Neon project, GitHub sign-in and `REHEARSE_SECRET`. `secrets:hosted` refuses those of development. The E2B project is the same one, with a key of its own: sandboxes carry a label of the installation, so neither removes the other's, and the prepared images are there already. Development never touches people's data.

### 9. Watching
- `/api/health/live` answers without the database, so that watching does not keep Neon awake. The server's own log goes to CloudWatch for 14 days. Access logs stay off, because they would store visitors' addresses.
- The server opens the public address every minute, like a visitor, and tells CloudWatch whether it answered. No number for five minutes counts as no answer, so this also covers a server that is gone.
- Alarms by email: the server or the app does not answer for 5 minutes, more than 5% failed requests, a line marked `[alert]` (database over 80% full, 80% of a day's shared sandbox time used, E2B refuses or runs nothing), and AWS cost.
- `npm run service:status` shows today's numbers. It gives counts only.

### 10. Terms and privacy
Two plain pages in `site/`, written from what the code stores. A test compares the tables and columns of the database with a list the policy is written from, so that a new column cannot be forgotten. I draft them; the owner reads them, decides the contact address and the lowest age, and is responsible for them. They are not checked by a lawyer.

## Risks / Trade-offs

- [E2B blocks the account, because its terms ask for permission that was not asked for] → Accepted by the owner. Rounds would stop; accounts, reports and replays stay. Asking later stays possible, and other services stay possible behind `Sandbox`.
- [The credit ends a few weeks after the start] → Nobody is billed, and the start screen says it in time. Without a decision of the owner, no new rounds can start from 1 February 2027. E2B's startup program ($20,000 of credit) says that individual developers can apply, but also that teams without a company cannot; the owner can try.
- [AWS bills after the credit] → Cost alarm, no part that grows with use except traffic above 1 TB, and a list for removing everything.
- [A hole in our server reaches everybody's keys] → One container without rights at AWS beyond its own secrets, not run as root, no shell in from outside; checks as a stranger in group 7.
- [The database is full] → Limits per round and day, an alarm at 80%, deleting. 1 GB holds about 8,000 rounds.
- [The address depends on the owner's domain] → If it is not renewed, the service is reachable again after changing `PUBLIC_URL` and the GitHub sign-in to the `d….cloudfront.net` name.

## Migration Plan

1. Groups 2 to 5 change only the code and are used on the owner's computer.
2. Group 6 puts it online with closed sign-ups; only the owner has an account.
3. Group 7 checks it as a stranger would, then the owner opens it.

Going back: `SIGN_UPS=closed` stops new people; the previous image can be started again; removing the parts at AWS ends all cost there and leaves the database as it is.

# Proposal

## Why

Hosted mode has accounts, a database and cloud sandboxes, but it runs only on the owner's computer. This change puts it on a public address where anyone with a GitHub account can play, without letting strangers run up a bill or use up the service for everybody else (`PLAN.md` section 12, piece 3 of 4).

## What Changes

- **A public address** over HTTPS, on the owner's AWS account. One small server, one command to deploy, and the previous version can be put back.
- **Open to everyone from the first day.** Sign-ups stay closed until the owner has checked the live service. Then one setting opens them.
- **Limits**: rounds and sandbox time per person and day, sandbox time of everybody together per day, stored data per round, and requests per minute. When a limit is reached, the page says which one and when it ends.
- **All sandboxes run on the owner's E2B account.** Nobody needs an E2B key. They are paid from its free credit, which ends on 1 February 2027. A setting names the last day on which rounds can start, and the start screen says so. An own AI key stays optional, and is needed only for the assistant.
- **Deleting**: a person can delete one ended round, or their whole account with everything in it.
- **Terms and a privacy policy**, linked where people sign in.
- **Monitoring**: an email to the owner when the service is down, fails often, or costs more than expected, and one command that shows today's use.
- **Going down cleanly**: a deploy or restart in the middle of a round loses nothing that was recorded.
- Local mode stays as it is.

The first task group is a trial. It stops the change if the server cannot be reached as planned.

Out of scope: a paid plan or AI included (piece 4), playing on one's own E2B key, more than one server, sign-in with Google, sending email to players, downloading one's own data, percentiles, import mode, and any change to scoring or to how the assistant answers.

## Capabilities

### New Capabilities

- `public-service`: the public address, what the outside can reach, opening and closing sign-ups, terms and privacy pages, restarts, and what the owner is told.
- `fair-use`: limits per person, per round and for everybody together, and what a person sees when one is reached.
- `data-removal`: deleting a round or an account.

### Modified Capabilities

- `run-mode`: hosted mode may accept connections from other computers, if it is set up for a public address. Local mode never does.

## Impact

- **Server:** serves the built page itself; a place for the limits; new routes for the limits, deleting and the state of the service; an orderly stop. A new table for daily use.
- **Web app:** messages for limits, delete buttons in My rounds and the account menu, links to the terms.
- **Landing page:** a way into the app, `/terms` and `/privacy`.
- **New in the repository:** a container image, a guide with the rules and scripts for the AWS console, and a GitHub Actions workflow that tests every change and deploys on request.
- **Dependencies:** none planned for the server.
- **Privacy:** names, email addresses, rounds and encrypted keys of other people are now stored. Their code runs at E2B, the database is at Neon and the server at AWS. Addresses of visitors are used in memory for limits and are not stored.
- **Money:** about $5 to $6 a month at AWS, paid from the owner's credit while it lasts. The server itself is in AWS's free trial until 31 December 2027. See `design.md` decision 2 for what happens when the credit ends.
- **User steps:** do the AWS steps, create a second GitHub sign-in for the public address, enter the secrets, choose a contact address, and read the terms and the privacy policy.
- **Order:** `cloud-sandbox`, then `accounts-and-database`, are archived before this change, because it changes their specifications.

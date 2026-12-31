# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: software engineers preparing for coding interview rounds where an AI assistant is allowed. They practise alone, on their own machine or in the public service, before a real round, and want to know whether they work well with an AI under time pressure, not only whether they can solve the problem.

Later (not built): teams that run these rounds. Surfaces stay candidate-first until that phase exists.

## Product Purpose

Rehearse gives a candidate a realistic AI-assisted round to practise on: a real repository with seeded bugs and tickets written as user complaints, or a feature to build in stages, with a sandboxed terminal and a test suite. At the end it scores how they worked (reproducing before fixing, breaking work down, testing discipline, code quality, time management, and, with the assistant on, prompt quality and checking the AI's code), not only how many bugs they fixed or stages they passed. Success is a candidate who walks into a real round having rehearsed the format and seen their own habits measured.

## Positioning

Practice for AI-assisted rounds specifically ("LeetCode for AI rounds"), with two properties a generic practice site cannot claim truthfully:
- Scoring that cannot be gamed: tests and their configuration are taken from an untouched copy, each scored run is a fresh isolated container, and the answers are never reachable during the attempt.
- Feedback from published rules: the same session always produces the same report, and every score shows the rule and the measurements behind it.

## Operating Context

Runs locally and is open source. A candidate installs it with Node 22 and Docker (`npm install && npm run setup && npm run dev`) and opens it in the browser at `127.0.0.1:5173`. An attempt takes about an hour (60 minutes for a bug-fix round, 45 for the staged one): a timed round shows a countdown and finishes by itself when time runs out; free practice has no timer.

## Capabilities and Constraints

Works today:
- Bug-fix rounds on five services: a movie watchlist (pool of 19), an issue tracker, a loan service, a community board with password reset and moderation (pools of 10) and event booking with a waitlist (pool of 18). Each is playable in the stack the candidate chooses at the start: Express + TypeScript + Jest, Django + Django REST Framework + pytest, or Spring Boot + Spring Data JPA + JUnit. The tickets, the API and the tests are the same in every stack, and the report names the stack. Each attempt draws six seeded bugs from the pool, so a round can be replayed; the newer pools mix small slips with deeper bugs (wrong rows, permissions, state, time and rounding).
- A staged round on Maze Solver, a small Python + pytest program: five stages, from a wrong path to the shortest path, one-way cells, keys and doors, and bombs. A test run that passes everything so far unlocks the next stage, with its own task text and tests; later stages stay hidden until then, and earlier ones must keep passing. The score, explain step, report and replay count stages instead of tickets.
- Browser IDE: file tree, editor, terminal in a sandbox with no network, tests with streamed output, live score.
- Tamper-proof scoring and a session log of saves, pastes, runs and commands.
- Finish, explain step and report: scorecard, readiness band (on track, borderline, needs work), each ticket fixed or missed with its fix (or each stage with its intended approach), up to three suggestions.
- Replay of a finished attempt: step through the session by saves, test runs, prompts, replies and terminal commands, seeing the files, chat and test results as they were. Areas, suggestions and tickets in the report link to the moment behind them. It shows what was saved, not the typing in between.
- A written narrative of a report, only when the candidate asks: an overview and a paragraph per scored area from the model, on the candidate's own key, citing moments that open in the replay. It also judges each explanation the candidate gave against the reference fix: right, partly right or not right, and why. It never changes a score.
- Five round templates chosen on the setup screen: open assistant, limited assistant, untrusted assistant (60 minutes each), staged build (45 minutes) and free practice (no timer, every assistant setting yours). Each card states the rules in words, including whether the assistant may be wrong. In the untrusted round the assistant may propose code, and some of its proposed changes are subtly wrong on purpose; it never says which. The report then lists each planted flaw and whether it was ignored, caught or kept, and checking the AI is capped when a planted flaw was kept.
- Read-only AI assistant, optional per attempt and off until you add your own API key: a Google AI Studio (Gemini) key, an Anthropic (Claude) key, or both, in which case you choose the provider you start with and can switch between them for each prompt. It explains code, errors and failing tests and hints at where to look, but never writes the fix: this is interview practice. It can read, search and list the repository's files and cannot change anything. You choose full repository or current file only, a strong or weak model (switchable for each prompt) and a message budget; a token cap applies, the chat shows tokens and context used, and you can steer a reply while it streams or stop it. The report shows how many messages and tokens were used, and scores prompt quality (prompts that name a file, test, function or error) and checking the AI (running the tests after pasting its code). With the assistant on, your prompts, the open file or selection and the files the assistant reads are sent to the provider that answers each prompt (Google or Anthropic) through your key, and billed to your own account with it; nothing else is.

Not built yet (must be labelled as such wherever shown):
- Vertex AI, and using your own Claude sign-in instead of an API key.
- More stacks than those three, more staged challenges, a monthly fee with the AI included.

Terminology: attempt, challenge, ticket, stage, scored run, protected files, report, readiness band. No company names anywhere in the product or its content.

## Evidence on Hand

- The product itself: real screens of the IDE, the explain step and the report can be shown.
- No users, customers, testimonials, logos, benchmarks, download counts or press yet. Do not fabricate any of these.
- No public repository URL recorded yet.

## Product Principles

1. Honest about what works: anything not built is labelled as next or later.
2. The score has to mean something: integrity rules come before features.
3. Feedback a candidate can act on: every score names its rule and evidence.
4. Local first, and honest about what leaves: attempts, files, scores and the session log stay on the candidate's machine. The one exception is the optional assistant, which sends the prompt, the open file or selection and the files it reads to the configured provider, through the candidate's own key. Asking for a report's narrative also sends its scores, the explanations with their reference fixes, and a summary of the session log (prompts and terminal commands included, no files). The app says so wherever the assistant is switched on and beside the narrative button, and the key never reaches the browser, the attempt folder or the log.

## Accessibility & Inclusion

WCAG AA contrast in every theme; reduced-motion support for all animation; keyboard-reachable controls.

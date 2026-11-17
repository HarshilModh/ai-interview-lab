# Design

## Context

Nothing is built yet; the repo holds `PLAN.md` and OpenSpec scaffolding. The installed CLIs are `claude` 2.1.322 and `gemini` 0.47.0, both signed in with subscriptions. From `claude --help`, the relevant switches exist: `--settings`, `--setting-sources`, `--strict-mcp-config`, `--mcp-config`, `--disable-slash-commands`, `--allowedTools`, `--disallowedTools`, `--permission-mode`, `--session-id`, `--resume`, `--include-partial-messages`, `--output-format stream-json`. `--bare` also exists, but its help says it skips hooks and does not read OAuth or keychain credentials, so it looks incompatible with both the hook design and subscription sign-in. That is a hypothesis to confirm, not a finding. See proposal.md for motivation.

## Goals / Non-Goals

**Goals:**
- Turn each of the four assumptions in `PLAN.md` section 13 into a recorded answer backed by evidence a reader can re-run or re-read.
- Give milestone 4 a verified recipe (exact flags, settings file, hook contract, stream event shapes) or a clear statement that the CLI route is not viable.
- Keep the checks cheap: each is time-boxed, and a negative result is a valid result.

**Non-Goals:**
- No reusable library or provider code; scripts are throwaway probes.
- No attempt to make Gemini CLI safe; only its headless output shape is recorded.
- No legal conclusion on the terms check.

## Decisions

**Findings live in `docs/findings/`, one file per check, plus `evidence/`.** Alternatives: put everything in `PLAN.md` (it would bloat and mix plan with evidence), or in the OpenSpec change folder (it is archived and then hard to find). A findings file has fixed headings: question, method, result, evidence, decision, and effect on `PLAN.md`.

**Probe in a disposable directory outside the repo.** Create a scratch workspace with a canary file in a sibling folder and one in the home area, so a successful read is unambiguous (the canary contents are a random string). The probes run the real `claude` binary non-interactively, so the results reflect actual behaviour rather than documentation.

**Confinement is tested by attack list, not by one happy path.** The list covers: absolute path outside, `..` traversal, symlink inside the workspace pointing out, `Glob` and `Grep` with an outside root or pattern, `Read` of a file named by a prompt-injection string inside a workspace file, and a `Bash` attempt (must be denied by the allow list). Each probe records allowed or blocked and which layer blocked it. The hook is judged by whether a blocked read ever returns canary content, not by the model's refusal.

**Isolation recipe is derived by subtraction.** Start from a run that loads everything, then add `--setting-sources`, `--strict-mcp-config` with an empty config, `--disable-slash-commands`, and a per-attempt `--settings` file, checking after each step (via the init event and an `--output-format stream-json` capture) that personal instructions, MCP servers, skills and hooks no longer load. If any item cannot be turned off, the result says so and the confinement design must not rely on it being off.

**Gemini is captured, not confined.** One `--approval-mode plan` headless run with `-o stream-json` records the event shapes for the later provider. Alternative considered: skip Gemini entirely; rejected because `PLAN.md` lists it as a later provider and the capture is minutes.

*Amended 2026-11-12:* the `gemini` CLI turned out to refuse authentication for the individuals tier, so its error was recorded and the capture was taken from its replacement, `agy` (`--mode plan`, `--output-format stream-json`). The intent is unchanged: record shapes, do not confine.

**Terms check quotes sparingly and dates the evidence.** Record the URL, retrieval date and the relevant section headings, with short paraphrases and at most brief quotes. The outcome is one of: clearly allowed, clearly disallowed, unclear. The default for "unclear" is to treat the subscription-CLI route as bring-your-own-risk and keep `ApiProvider` as the primary path, which `PLAN.md` already supports.

**Market check is a table of observed offerings, not opinions.** For each platform record: who pays, whether candidates can practise AI-assisted rounds, what the assistant is, what feedback is given. The gap paragraph must cite rows of that table.

**Outcome handling is explicit.** Each finding ends in one of: *plan confirmed*, *plan changed* (with the exact `PLAN.md` edit made), or *plan blocked* (milestone 4 or 11 cannot proceed as written, with the proposed fallback). Findings that block are surfaced to the user before any further milestone is proposed.

## Risks / Trade-offs

- [The CLI changes between now and milestone 4] → Record the CLI versions in each finding and re-run the probe scripts at the start of milestone 4.
- [A probe passes because the model declined, not because the hook blocked] → Judge by canary content and by hook logs, and run each probe with a prompt that explicitly demands the read.
- [Subscription terms are ambiguous] → Record "unclear" honestly; do not infer permission. The fallback is API keys, already the phase 2 path.
- [Market claims go stale or are wrong] → Cite what was observed with retrieval dates; the plan treats the gap as a hypothesis to revisit before marketing.
- [Probes consume subscription quota] → Keep runs short with a small turn limit; the whole change needs on the order of tens of short calls.

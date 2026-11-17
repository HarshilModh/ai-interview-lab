# Proposal

## Why

`PLAN.md` rests on four assumptions that nobody has verified: how the installed `claude` CLI behaves (event shapes, flags for isolating it from the user's own config, hooks), whether a path-checking hook really confines the assistant to the attempt workspace, whether an open-source tool may drive a user's own signed-in subscription CLI, and what existing platforms already offer candidates. Milestones 4 (assistant) and 11 (hosted) are built directly on these answers. Checking now costs a day; finding out during milestone 4 can force a redesign of the assistant layer.

## What Changes

- Run four time-boxed checks and record each answer, with evidence, in `docs/findings/`:
  1. **CLI behaviour**: capture a real stream-json run from `claude`, and a headless run from `gemini` (or, since that CLI no longer authenticates, its replacement `agy`); confirm the flags needed to isolate the CLI from personal settings, MCP servers, skills and hooks; confirm how a per-attempt settings file and a pre-tool-use hook are supplied.
  2. **Confinement**: build a throwaway hook and probe it against reads outside a scratch workspace (a sibling folder, the home folder, symlinks, `..` paths, `Grep`/`Glob` with outside roots).
  3. **Terms**: read the current consumer terms for the Claude and Gemini subscriptions and record what they say about automated or third-party use of a signed-in CLI.
  4. **Market**: survey what existing interview and prep platforms offer candidates for AI-assisted rounds, and write the gap in one paragraph.
- Write a decision record that states, for each check, the answer and the resulting change (if any) to `PLAN.md`, and apply those edits to `PLAN.md`.
- Produce the capture and probe scripts as throwaway material under `docs/findings/evidence/`, not as product code.

Out of scope: any product code (`web/`, `server/`, `sandbox/`); building the real `ClaudeCliProvider`; Gemini CLI confinement (deferred past launch in `PLAN.md` section 7, so only its headless output shape is captured); legal advice (the terms check records what the text says and flags doubt, it does not give a legal opinion); pricing decisions.

Implements `PLAN.md` section 13 and section 11 milestone 0.

## Capabilities

### New Capabilities

None. This change produces findings, not product behaviour. Requirements for the assistant and its confinement are specified in the milestone 4 change, once the findings say what is achievable.

### Modified Capabilities

None.

## Impact

- New `docs/findings/` folder with one findings file per check plus an `evidence/` folder.
- Possible edits to `PLAN.md` sections 7, 11, 12 and 13 depending on the findings.
- No dependencies added to the product; no changes to `openspec/specs/`.
- `.openspec.yaml` sets `skip_specs: true` because no spec-level behaviour changes.

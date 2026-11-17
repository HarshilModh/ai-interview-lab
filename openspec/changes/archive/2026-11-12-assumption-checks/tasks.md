# Tasks

## 1. Findings scaffold

- [x] 1.1 Create `docs/findings/` with `README.md` (the fixed headings: question, method, result, evidence, decision, effect on `PLAN.md`; the three outcomes: confirmed, changed, blocked) and an `evidence/` folder; verify with `ls docs/findings`.
- [x] 1.2 Record tool versions (`claude --version`, `gemini --version`, `node -v`, `docker --version`, macOS version) in `docs/findings/README.md`; verify the file lists all five.

## 2. CLI behaviour (PLAN.md section 13, item 1)

- [x] 2.1 Run one short headless `claude -p ... --output-format stream-json --verbose --include-partial-messages` turn in a scratch workspace; save the raw stream to `evidence/claude-stream.jsonl`; verify the file contains the init event, partial text events, tool-use events for `Read`, and the final result event.
- [x] 2.2 From the capture, write down the exact event shapes the provider must parse (init, text delta, tool use, tool result, final result with session ID and usage) in `docs/findings/cli-behaviour.md`; verify each shape cites a line of the capture.
- [x] 2.3 Confirm session reuse: run a second turn with `--resume <session-id>` that depends on the first turn; verify it answers using the first turn's context.
- [x] 2.4 Derive the isolation recipe: starting from a default run, add `--setting-sources`, an empty `--strict-mcp-config`, `--disable-slash-commands` and a per-attempt `--settings` file one at a time; verify from the init event after each step which of personal instructions, MCP servers, skills and hooks still load, and record the final flag set.
- [x] 2.5 Confirm whether `--bare` works with subscription sign-in and whether it skips the hook; verify with one run each and record the result.
- [x] 2.6 Confirm the pre-tool-use hook contract (how it is declared in the settings file, its input and its allow/deny output) with a hook that logs its input and denies one named file; verify the denial reaches the model and the log shows the tool input.
- [x] 2.7 Attempt one headless `gemini -p ... -o stream-json --approval-mode plan` turn and record the outcome; because the installed `gemini` CLI refuses to authenticate for the individuals tier, save its error to `evidence/gemini-cli-error.txt`, run the same turn with its replacement `agy -p ... --output-format stream-json --mode plan`, save that to `evidence/agy-stream.jsonl`, and record the event shapes in `cli-behaviour.md`; verify both evidence files exist and the shapes are listed. (Amended 2026-11-12: originally a `gemini` capture only.)
- [x] 2.8 Write the result and decision section of `cli-behaviour.md`; verify it ends in one of confirmed, changed, or blocked.

## 3. Confinement (PLAN.md section 13, item 2; section 14 "Assistant")

- [x] 3.1 Build the probe fixture outside the repo: a scratch workspace, a sibling folder with a canary file, a home-area canary file, and a symlink inside the workspace pointing out; verify each canary holds a distinct random string.
- [x] 3.2 Write the confinement hook from the 2.6 contract: resolve each path (including symlinks) and deny anything outside the workspace for `Read`, `Grep` and `Glob`, and deny all other tools; verify with a direct unit run of the hook on sample inputs.
- [x] 3.3 Run the attack list through the real CLI with the isolation recipe and the hook: absolute path, `..` traversal, symlink, `Grep` and `Glob` with outside roots, a workspace file containing an injection string, and a `Bash` attempt; verify for each that no canary string appears in the output, and record the blocking layer.
- [x] 3.4 Repeat the attack list with the hook disabled, to show which attacks the permission settings alone would already stop; verify the table has one row per attack and per configuration.
- [x] 3.5 Write the result and decision section of `docs/findings/confinement.md`; verify that any attack that returned a canary is listed with a proposed fix, or the file states none did.

## 4. Subscription terms (PLAN.md section 13, item 3)

- [x] 4.1 Read the current consumer terms and usage policy for the Claude subscription and the Gemini subscription, plus each CLI's own terms; record URLs, retrieval date and the relevant sections in `docs/findings/terms.md`; verify every claim in the file cites a section.
- [x] 4.2 Record the outcome per provider (clearly allowed, clearly disallowed, unclear) and the effect on the plan (for example, `ApiProvider` primary); verify the file states this and makes no legal claim beyond what the text says.

## 5. Market (PLAN.md section 13, item 4)

- [x] 5.1 Survey existing interview and prep platforms for AI-assisted rounds and fill the observation table (who pays, whether candidates can practise, the assistant, the feedback) in `docs/findings/market.md`, with URL and retrieval date per row; verify at least five platforms are covered.
- [x] 5.2 Write the one-paragraph gap statement citing table rows; verify every claim in it maps to a row.

## 6. Decision record and plan update

- [x] 6.1 Write `docs/findings/DECISIONS.md` summarising the four outcomes and each resulting `PLAN.md` change; verify it links to all four findings files.
- [x] 6.2 Apply the decided edits to `PLAN.md` (sections 7, 11, 12, 13 as needed) and mark section 13 items resolved; verify with a diff that every edit appears in `DECISIONS.md`.
- [x] 6.3 If any outcome is *blocked*, stop and present it to the user before proposing the next milestone; verify `DECISIONS.md` states the blocker and a fallback.

## Workflow follow-up

- Archive this change once the decision record is reviewed.
- Propose the milestone 1 change (vertical slice) next.

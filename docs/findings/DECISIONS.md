# Milestone 0 decisions

Recorded 2026-11-11. Each outcome links to its finding, and each `PLAN.md` edit is listed.

| # | Check | Outcome | Finding |
|---|---|---|---|
| 1 | CLI behaviour | **Changed** | [cli-behaviour.md](cli-behaviour.md) |
| 2 | Confinement | **Confirmed, with a change** | [confinement.md](confinement.md) |
| 3 | Terms | **Changed** | [terms.md](terms.md) |
| 4 | Market | **Changed** | [market.md](market.md) |

No outcome is **blocked**: milestone 4 and the hosted phase can proceed as now written.

## 1. CLI behaviour: changed

- The `claude` stream-json shapes, the isolation recipe, session reuse and the hook contract are verified and recorded.
- The default headless run loads the user's whole environment (525 tools, 38 MCP servers, the personal `CLAUDE.md`). `--restricted --tools Read,Grep,Glob` plus an empty MCP config, `--disable-slash-commands` and a per-attempt `--settings` file leaves exactly three tools and no personal instructions.
- `--bare` cannot be used: it never reads subscription credentials.
- The installed `gemini` CLI fails for the individuals tier ("no longer supported"). Its replacement `agy` has a similar headless shape but, in plan mode, ran shell commands, read unrelated files and wrote a file.

**`PLAN.md` edits:** section 7 (`ClaudeCliProvider` bullet replaced with the verified invocation; Gemini CLI bullet replaced with a note that no Google CLI ships at launch).

## 2. Confinement: confirmed, with a change

- `--restricted` alone and `--restricted` plus the hook both gave 0 leaks across 9 attacks (absolute path, `../`, symlinked file, symlinked directory, `Grep` and `Glob` outside paths, injection, home-folder file, shell request).
- Plan mode with a tool allow-list alone leaked in 8 of 9. The plan's original reliance on plan mode would have let the assistant read anything the user's account can read.
- The write-only hash check cannot detect reads.

**`PLAN.md` edits:** section 7 (two-layer confinement; plan mode is not a control; hash check is for writes only; version pinned; `doctor` runs the canary probe); section 11 (milestone 10 `doctor`); section 14 (symlink, home-folder and sibling-folder reads).

## 3. Terms: changed

- Claude, local and user-run, unmodified binary, no credential handling: unclear, leaning allowed. Hosted use of Claude Code for others needs the Commercial Terms and per-user sign-in, so it is out.
- Google: clause 6 treats using third-party tools to access the service as a breach, with no carve-out for launching the official CLI, and no official answer exists. Treated as not safe to ship.
- The product name must not include Claude, Claude Code, Anthropic, Google, Gemini or Antigravity.

**`PLAN.md` edits:** top note (naming); section 1 (phase 1 AI column); section 4 (diagram); section 7 (API key primary, CLI opt-in, Google CLIs dropped); section 12 (hosted phase never runs a vendor CLI).

## 4. Market: changed

- Candidate-side AI-assisted practice already exists (NeetCode's beta, MockIF). The gap is narrower than assumed; the differentiators in section 2 are unverified until both products are tried by hand.

**`PLAN.md` edits:** section 2 (competitors and the differentiators to protect); section 12 (pricing to be set after looking at their pricing); section 13 (resolved).

## Other `PLAN.md` edits

- Section 11, milestone 4: `ApiProvider` first, then the opt-in CLI provider.
- Section 13: replaced the four to-do items with their outcomes.

## Open items

1. **Task 2.7** originally asked for a `gemini` capture, which is impossible (the CLI refuses to authenticate). With the user's approval on 2026-11-12 the task was amended to record that error and capture `agy` instead, and is marked done.
2. **Hands-on market check** (a person is needed): one session each on NeetCode's beta and MockIF's free credits, noting what the assistant can see and whether it ever gives a wrong answer. The Chai Prep coding round added on 2026-12-02 was dropped on 2026-12-05 at the user's decision: the scoring rules for prompt quality and checking the AI no longer wait for it and are designed from our own signals.
3. **Terms re-check** before launch, and consider asking Anthropic through the contact route its page offers.
4. **Race conditions** in confinement (a link swapped between the hook's check and the read) were not tested.

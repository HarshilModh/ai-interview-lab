# Findings: milestone 0 assumption checks

Each finding file answers one assumption from `PLAN.md` section 13. Every file uses these headings:

1. **Question**: what was being checked.
2. **Method**: exactly what was run, so it can be repeated.
3. **Result**: what was observed.
4. **Evidence**: files in `evidence/`, or cited sources with retrieval dates.
5. **Decision**: one of *confirmed*, *changed* or *blocked*.
6. **Effect on `PLAN.md`**: the edit made, or "none".

Outcomes:

- **Confirmed**: the plan holds as written.
- **Changed**: the plan needed an edit; the edit is named.
- **Blocked**: a later milestone cannot proceed as written; the fallback is named.

## Findings

| File | Checks |
|---|---|
| [cli-behaviour.md](cli-behaviour.md) | Event shapes, isolation flags, hook contract |
| [confinement.md](confinement.md) | Whether the hook keeps the assistant inside the workspace |
| [terms.md](terms.md) | Subscription terms for driving a signed-in CLI |
| [market.md](market.md) | What existing platforms offer candidates |
| [DECISIONS.md](DECISIONS.md) | Summary of all outcomes and resulting plan edits |

## Tool versions (recorded 2026-11-11)

| Tool | Version |
|---|---|
| `claude` | 2.1.322 (Claude Code) |
| `gemini` | 0.47.0 |
| Node | v22.22.2 |
| Docker | 29.8.2 |
| macOS | 27.0.1 (Darwin 27.0.0, arm64) |

Re-run the probes in `evidence/` at the start of milestone 4, since the CLIs change.

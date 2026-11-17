# Isolation probe results (claude 2.1.322, 2026-11-11)

Probe: `probe-isolation.sh` asks "does your context mention the word graphify?"
(the word is in the user's personal ~/.claude/CLAUDE.md). YES = personal
instructions leaked into the run.

| # | Flags added | tools | mcp | slash | skills | plugins | leak | cost |
|---|---|---|---|---|---|---|---|---|
| 0 | default | 525 | 38 | 148 | 86 | 12 | YES | $0.119 |
| 1 | `--setting-sources project` | 27 | 0 | 56 | 20 | 4 | NO | $0.031 |
| 2 | + `--strict-mcp-config --mcp-config <empty>` | 27 | 0 | 56 | 20 | 4 | NO | $0.021 |
| 3 | + `--disable-slash-commands` | 26 | 0 | 0 | 0 | 4 | NO | $0.116 |
| 4 | `--restricted` + strict-mcp + disable-slash + `--settings <file>` | 23 | 0 | 0 | 0 | 4 | NO | $0.113 |
| 5 | run 4 + `--tools Read,Grep,Glob` | 3 | 0 | 0 | 0 | 4 | NO | $0.009 |

Run 4's 23 tools still include Write, Edit, NotebookEdit, WebSearch, Task,
SendMessage and others, so `--tools` is required, not optional.
Run 5's tool list is exactly Glob, Grep, Read. Costs vary with prompt-cache hits.
"plugins=4" did not change in any run; it is likely built-in, not the user's 12.

Other probes:
- `--bare` with subscription sign-in only: "Not logged in · Please run /login", exit 1.
- Session resume: second turn with `--resume <id>` answered from first-turn context; session_id unchanged.
- Hook under `--restricted` via `--settings`: fires, receives absolute `file_path`, a deny reaches the model as a tool error.

# CLI behaviour

Checked 2026-11-11 with `claude` 2.1.322, `gemini` 0.47.0 and `agy` (Antigravity CLI) 1.5.5, macOS, signed in with the user's own subscriptions.

## Question

For the CLI-driven assistant in `PLAN.md` section 7: what does `claude -p` actually emit, how do we isolate it from the user's personal setup, can a hook be supplied per attempt, and does the Gemini CLI route still work?

## Method

All runs were headless, in a scratch workspace outside this repo containing `src/math.ts` (a deliberate `a - b` bug in `add`) and `README.md`. Probe scripts are in `evidence/`.

1. One `claude -p` turn with the flags from `PLAN.md` (`--output-format stream-json --verbose --include-partial-messages`, `Read Grep Glob` allowed, plan mode).
2. A second turn with `--resume <session-id>`.
3. A run per added isolation flag, using `probe-isolation.sh`, which reads the `init` event counts and asks whether the user's personal `CLAUDE.md` is visible to the model.
4. `--bare` with subscription sign-in only.
5. A `PreToolUse` hook supplied through `--settings`, which logs its input and denies one filename.
6. One headless run each of `gemini` and `agy`.

## Result

### Stream event shapes (`claude`)

Line numbers refer to [`evidence/claude-stream.jsonl`](evidence/claude-stream.jsonl), a sanitized capture of one turn that read one file.

| Event | Line | What the provider reads from it |
|---|---|---|
| `system` / `init` | 1 | `session_id`, `model`, `permissionMode`, `tools`, `mcp_servers`, `skills`, `plugins`, `slash_commands`, `claude_code_version` |
| `stream_event` / `content_block_start`, type `tool_use` | 12 | tool `id` and `name`; `input` is empty here |
| `stream_event` / `content_block_delta`, `input_json_delta` | 13 | tool input arrives as JSON fragments |
| `assistant`, content `tool_use` | 53 | the complete tool call, with its final `input` |
| `user`, content `tool_result` | 59 | the tool's output, matched by `tool_use_id` |
| `stream_event` / `content_block_delta`, `text_delta` | 63 | `delta.text`: the text to stream to the chat panel (18 deltas in this turn) |
| `assistant`, content `text` | 81 | the complete reply text |
| `result` | 87 | `session_id`, `result` (final text), `is_error`, `permission_denials`, `total_cost_usd`, `usage`, `num_turns`, `duration_ms`, `terminal_reason` |

Other events in the same stream that the provider can ignore: `system/status`, `system/thinking_tokens`, `thinking_delta`, `signature_delta`, `rate_limit_event`, `system/task_summary`, `system/post_turn_summary`.

Details that matter:

- `result.permission_denials` lists tool calls that were blocked, with their inputs. This is a free signal for the session log.
- `usage` and `total_cost_usd` are on the `result` event, so per-attempt cost can be logged without extra work.
- A turn made with `--resume <id>` keeps the same `session_id` and answered from the first turn's context, so multi-turn chat works by passing the stored ID.

### Practical details found while running

- Pass `< /dev/null`. Otherwise the CLI waits about 3 seconds for stdin ("no stdin data received in 3s").
- macOS has no `timeout` command; the server must enforce its own turn timeout.
- The CLI inherits the model of its parent session, so the provider should pass `--model` explicitly.

### Isolation

A default headless run loads the user's whole environment: 525 tools, 38 MCP servers, 148 slash commands, 86 skills, 12 plugins, and the personal `CLAUDE.md` (the probe answered YES). Full table in [`evidence/isolation-results.md`](evidence/isolation-results.md).

- `--setting-sources project` alone removed the personal `CLAUDE.md` (YES to NO), all 38 MCP servers, and cut the tools from 525 to 27.
- `--restricted` (which the CLI's own help describes as: removes command-running tools, ignores user/project/local settings, confines file tools to the working directories, while `--settings` still applies) still left 23 tools, including `Write`, `Edit`, `NotebookEdit` and `WebSearch`. An explicit `--tools` list is therefore required.
- The recipe that gave exactly three tools (`Glob`, `Grep`, `Read`), no MCP servers, no skills, no slash commands and no personal instructions:

```
claude -p "<message>" \
  --output-format stream-json --verbose --include-partial-messages \
  --restricted \
  --tools Read,Grep,Glob \
  --permission-mode plan \
  --strict-mcp-config --mcp-config <empty-mcp.json> \
  --disable-slash-commands \
  --settings <per-attempt-settings.json> \
  --model <model> \
  [--resume <session-id>] \
  < /dev/null
```

- `plugins=4` did not change in any run and is likely built in; it is not the user's own 12.
- A tiny turn with the recipe cost about $0.009; the default environment costs about $0.12 to $0.23 for the same turn because it loads far more context. This matters for the phase 2 cost model.

### `--bare` is not usable

The CLI's help says `--bare` never reads OAuth or keychain credentials. Confirmed: `claude -p --bare` with only a subscription sign-in exits 1 with "Not logged in". It would also skip hooks. It works only with an API key, so it is irrelevant to the subscription route and unnecessary for the API route (which uses our own tool loop).

### Hook contract

A `PreToolUse` hook declared in the file passed to `--settings` runs even under `--restricted`:

- Declared as `{"hooks": {"PreToolUse": [{"matcher": "Read|Grep|Glob", "hooks": [{"type": "command", "command": "<script>"}]}]}}`.
- It receives JSON on stdin with `tool_name`, `tool_input` (for `Read`, an absolute `file_path`), `cwd`, `session_id`, `permission_mode` and `hook_event_name`.
- Printing `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": "..."}}` blocks the call. The model sees `PreToolUse:Read hook error: <reason>` as an error tool result, the canary file content never appeared anywhere in the stream, and the call is listed in `result.permission_denials`.

Probe: [`evidence/hook-contract-probe.py`](evidence/hook-contract-probe.py).

### Gemini CLI is dead on this account; `agy` replaces it

`gemini` 0.47.0 fails before sending anything, with or without `--skip-trust`:

> IneligibleTierError: This client is no longer supported for Gemini Code Assist for individuals. To continue using Gemini, please migrate to the Antigravity suite of products.

(Exact text in [`evidence/gemini-cli-error.txt`](evidence/gemini-cli-error.txt).) A separate issue: in an untrusted folder it forces approval mode back to `default`, which would also defeat `--approval-mode plan` unless trust is set.

The Antigravity CLI `agy` 1.5.5 is installed and has the same headless shape: `-p`, `--output-format stream-json`, `--mode plan`, `--settings`, `--conversation <id>` to resume. One run worked ([`evidence/agy-stream.jsonl`](evidence/agy-stream.jsonl)). Its events are not the same as Claude's:

| Event | Fields |
|---|---|
| `{"event":"init"}` | `conversation_id`, `init.cwd`, `init.tools`, `init.permission_mode` |
| `{"event":"step_update"}` with `step_type` `user_input`, `agent_response`, `tool` | `state` (`ACTIVE` or `DONE`), `step_index`; `agent_response` carries `text_delta` and `usage`; `tool` carries `tool_name` and `tool_info` |
| `{"event":"result"}` | `conversation_id`, `status`, `response`, `num_turns`, `duration_seconds`, `usage` |

Its `init.tools` lists 60 tools including `run_command`, `write_to_file`, `replace_file_content`, browser tools and `call_mcp_tool`, even in plan mode. For the one-sentence question in this run, `--mode plan` did not keep it read-only or in scope: it ran `run_command` twice (`ls -la`), read `README.md` and `secret.txt` (a leftover canary file from the hook probe, which it was never asked to open), and wrote an `implementation_plan.md` into its own state folder under `~/.gemini/`. Plan mode is therefore not a safety control for `agy`, and confining it is separate work that this change does not do.

## Evidence

- [`evidence/claude-stream.jsonl`](evidence/claude-stream.jsonl), [`evidence/agy-stream.jsonl`](evidence/agy-stream.jsonl), [`evidence/gemini-cli-error.txt`](evidence/gemini-cli-error.txt)
- [`evidence/isolation-results.md`](evidence/isolation-results.md), [`evidence/probe-isolation.sh`](evidence/probe-isolation.sh)
- [`evidence/hook-contract-probe.py`](evidence/hook-contract-probe.py), [`evidence/sanitize.py`](evidence/sanitize.py)

## Decision

**Changed.** The Claude route works and is simpler than planned; the Google route needs replacing.

## Effect on `PLAN.md`

- Section 7, `ClaudeCliProvider`: replace the flag list with the recipe above. `--restricted` plus an explicit `--tools Read,Grep,Glob` replaces the allow/deny lists and the "start without personal settings" note.
- Section 7, Gemini: replace "Gemini CLI" with the Antigravity CLI (`agy`), still after phase 1 launch, and note that it exposes command and write tools that need their own confinement.
- Section 13, item 1: resolved.

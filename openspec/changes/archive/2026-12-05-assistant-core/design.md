# Design

## Context

Facts from the current code that shape this design:

- `workspace.ts` has the path guard `resolveInside(workspaceRoot, relPath)`: it rejects absolute, `~` and `..` paths, follows symbolic links on the deepest existing part of the path, and rejects any segment in `HIDDEN` (`node_modules`, `.git`, `.lab`). An attempt's `meta/` and `baseline/` are siblings of `workspace/`, and `solution/` and `bugs/` live under `challenges/`, so everything the candidate must not see is already outside the workspace root.
- `readTree` lists the workspace without following links. `picomatch` is already a server dependency.
- Events are appended by the server through `logEvent`, which never fails the caller. The browser may only report `file-open` and `paste`, rate-limited to 30 per second, with the path checked by the guard. `EditorTabs.tsx` reports pastes through Monaco's `onDidPaste` with character and line counts only.
- Streaming to the browser uses server-sent events through `sseWriter` in `app.ts` (test runs and Finish). One run per attempt at a time is enforced with an in-memory flag (`isRunning`).
- `Deps` holds `sandbox` and `store`; `services.ts` wires the local implementations. `config.ts` reads `process.env` but nothing loads a `.env` file today. `.env` is already in `.gitignore`.
- The scorecard already has `prompts` and `checking` areas, returned as not scored with the reason "no assistant in this round". The report is a pure function of stored events, files and results.
- `docs/findings/evidence/confinement-probe.py` holds the canary attacks used to verify the CLI route; the same attacks apply to our own tools.

See `proposal.md` for motivation and scope, and the delta specs for required behaviour.

## Goals / Non-Goals

**Goals:**
- Confinement that holds whatever the model does: enforced in our tool functions, never by the system prompt.
- Every assistant interaction recorded in the event log, so the later scoring rules can be computed from events alone.
- Tests that never call a real model and still exercise streaming, tool calls and limits.
- The SDK is replaceable: nothing outside `server/src/assistant/` imports it.

**Non-Goals:**
- Prompt caching, history summarisation or token-saving tricks; the message budget keeps conversations short.
- Rendering full Markdown (tables, images, raw HTML) in replies.
- Choosing the budget or tier per attempt in the interface; they come from configuration until round templates exist.

## Decisions

### Module layout

```
server/src/assistant/
  AIProvider.ts      interface, ProviderStatus, Tier
  providers/
    gemini.ts        Gemini API key  (@ai-sdk/google)
    fake.ts          scripted model for tests
  credentials.ts     environment and credentials-file lookup, save, remove
  select.ts          the configured provider, resolved per request
  tools.ts           read_file, search, list_files over the path guard
  turn.ts            one assistant turn: checks, history, streaming, limits, events
  prompt.ts          system prompts (full repo, current file) and message assembly
  codeBlocks.ts      fenced-block extraction and paste matching
```

`AIProvider` is small on purpose:

```ts
interface AIProvider {
  id: "gemini" | "fake";
  status(): ProviderStatus;              // { usable, reason?, keySource?: "environment" | "settings-file" }
  model(tier: Tier): { modelId: string; model: LanguageModel };
}
```

`Deps` gains `assistant: { provider(): AIProvider }` so the provider is resolved per request (a key saved in settings takes effect without a restart), and tests inject the fake.

Alternative considered: writing the tool loop by hand against each vendor's SDK. Rejected for now: the Vercel AI SDK already handles streaming, multi-step tool calls and usage for Gemini and later Claude, and it ships mock models for tests. Because only `assistant/` imports it, replacing it later touches one folder.

### Provider selection

Gemini through an API key is the only provider in this change. The key comes from the environment first, then the credentials file; with neither, the provider reports itself unusable with a reason that says how to set a key. The key is passed explicitly to the SDK's provider factory, so the SDK never reads keys from the environment by itself. A provider choice (`ASSISTANT_PROVIDER`) comes back when a second provider exists.

Alternative considered: Vertex AI with application default credentials, to spend Google Cloud credits. Dropped on 2026-12-02: AI Studio keys are enough for now, and one provider means one dependency, one credential path and one live check fewer. It can return as another `AIProvider`.

### Credentials file

`~/.config/rehearse/credentials.json` (or `$XDG_CONFIG_HOME/rehearse/...`; `REHEARSE_CREDENTIALS_FILE` overrides it for tests). The directory is created with mode 0700 and the file with 0600, written atomically (temporary file, then rename). It holds only `{ "geminiApiKey": "..." }`.

Routes: `GET /api/assistant/settings` returns the provider status, key source, defaults (budget, tier, model IDs) and never the key. `PUT /api/assistant/settings/gemini-key` saves a key; `DELETE` removes it. Both refuse when the key comes from the environment. The existing local-host check covers these routes.

Alternative considered: writing the key into `.env`. Rejected: `.env` sits in the repository folder, where it can be copied or shared by accident, and editing it from the server would mix configuration with secrets.

### Configuration

`config.ts` calls `process.loadEnvFile()` for the repository's `.env` when it exists (Node 22, no new dependency). New settings, all with defaults and documented in `.env.example`:

| Variable | Default |
|---|---|
| `GEMINI_API_KEY` | unset |
| `ASSISTANT_MODEL_STRONG`, `ASSISTANT_MODEL_WEAK` | current Gemini models, chosen at implementation |
| `ASSISTANT_TIER` | `strong` |
| `ASSISTANT_MESSAGE_BUDGET` | `20` |
| `ASSISTANT_TOKEN_CAP` | `500000` per attempt |
| `ASSISTANT_CONTEXT_WINDOW` | `1048576` tokens (shown in the chat's context meter, recorded per attempt) |

Fixed limits in `config.ts`: 8 tool steps per turn (the last step runs with the tools switched off and a line asking the model to answer from what it has read, so a turn that reads a lot still ends with an answer; a model that asks for a tool there anyway ends the turn as `step-limit`), 60 seconds per model call, 180 seconds per turn, 40,000 characters per read, 100 search matches (each line cut to 300 characters), 300 listed paths, 50,000 characters of pasted text for matching, 4,000 characters per prompt. A search runs in a worker thread that is stopped after 5 seconds, so a pattern that backtracks badly cannot stall the server; searches and listings look at no more than 20,000 files. Hidden folders are refused in any letter case, since macOS and Windows file systems ignore case.

### Attempt record

```ts
assistant?: {
  enabled: boolean; context: "full-repo" | "current-file";
  messageBudget: number; tokenCap: number;
  tier: Tier; provider: "gemini" | "fake"; modelId: string;
};
assistantUsage?: { messagesUsed: number; inputTokens: number; outputTokens: number };
```

Set by `startAttempt` from the request body `{ challengeId, assistant: { enabled, context } }` and the configuration at that moment. A missing `assistant` means off. `assistantUsage` is a running total for the status view and the limits; the report recomputes usage from `reply` events so it stays a pure function of the log.

### One turn

`POST /api/attempts/:id/assistant/turns` with `{ text, file?: { path, content, selection? }, attachTestOutput?: boolean }`, answered with server-sent events.

1. Checks, each a JSON error before the stream opens: attempt active, assistant enabled, provider usable, messages left, token total under the cap, no turn in progress (in-memory flag per attempt, like `isRunning`), text present and under the prompt limit. In current-file mode `file.path` must pass the path guard; `file.content` is the editor's buffer (the candidate's own text, which may be unsaved) and is capped at the read limit.
2. Log `prompt`.
3. Messages: the system prompt for the mode, then each earlier prompt and reply as text only (no earlier tool results or attachments), then the new prompt with its attachments. Test output is the latest `test-run`'s output, taken from the server's own record, never from the browser.
4. `streamText` with our tools in full-repo mode and none in current-file mode, an explicit step limit (never the SDK's default), and an abort signal combining the per-call timeout, the turn timeout, the token cap and the browser disconnecting.
5. Stream to the browser: `text` (delta), `tool` (`{ kind, target, ok }`), `steer` (see below), then `done` (`{ replySeq, endReason, usage, messagesLeft }`) or `error` (`{ message, charged }`).
6. On the end: extract code blocks, log `reply`, update `assistantUsage`. A message is charged only when reply text was produced.

`endReason` is one of `complete`, `step-limit`, `token-cap`, `timeout`, `client-gone`, `stopped`, `provider-error`. The token cap is checked after each step from the SDK's usage, so a turn can exceed the cap by at most one step; the cap is described as approximate in `.env.example`.

`GET /api/attempts/:id/assistant/conversation` rebuilds the conversation for the browser from `prompt` and `reply` events, including tool activity, without attachments.

### Steering and Stop

Steering uses the AI SDK's experimental steering (`experimental_createSteering`), kept inside `turn.ts` like the rest of the SDK.

- Each turn creates one steering object, passes it to `streamText` as `experimental_steering`, and keeps it in memory next to the turn-in-progress flag until the turn ends.
- `POST /api/attempts/:id/assistant/turns/current/steer` with `{ text }`. Checks, each a JSON error: a turn is running for this attempt, the text is present and under the prompt limit, the budget still has a message after counting the running turn and the steers already pending, and the token total is under the cap. Then `steering.steer(text, { id })` and an immediate `202 { id }`.
- `interrupt` is not used: the SDK says a cancelled model call can still be billed and is not counted in usage, which would let a turn pass the token cap unseen. The message waits for the next step boundary. When the model was about to finish its answer, the SDK runs one more step with the message.
- Each steer's outcome is sent on the turn's open stream as `steer`: `{ id, delivered: true, step }` or `{ id, delivered: false, reason }`. Every steer has an outcome before `done`.
- A `steer` event is logged when the outcome is known: the text, `delivered`, `step` or `reason`, and `atChar`, the length of the reply text when it was delivered.
- Charging: a delivered steer uses one message when the reply text grew after `atChar`. One that was not delivered uses none.
- `POST /api/attempts/:id/assistant/turns/current/stop` aborts the turn with `endReason: "stopped"` (the browser disconnecting stays `client-gone`). Pending steers end as not delivered.
- History: later turns send the prompt, then the reply text split at each delivered steer's `atChar`, with the steer as a user message between the parts. The conversation route rebuilds the same order.
- The queued prompt lives in the browser: one prompt held while a reply streams and sent as a new turn when it ends, so it gets its own step limit. Steers that were not delivered move into it. The SDK's `queue()` is not used, because queued messages would share the running turn's step limit.

Provider errors are classified (`invalid-key`, `quota`, `model-not-found`, `network`, `timeout`, `other`) and the message shown is ours; raw SDK errors are written to the server console with anything that looks like the configured key replaced by `***`.

### Tools

| Tool | Input | Behaviour |
|---|---|---|
| `read_file` | `path` | `resolveInside`, regular files only, first 40,000 characters with a truncation note, binary files (a NUL byte) refused. |
| `search` | `pattern`, `path?` (folder), `ignoreCase?` | Walks the workspace (or the folder, through `resolveInside`) with `lstat`, never following links, skipping `HIDDEN` and files over 1 MB or binary. `pattern` is a JavaScript regular expression of at most 200 characters; an invalid one is searched as plain text. Returns `path:line: text`, at most 100 matches. |
| `list_files` | `pattern` | The same walk, filtered with `picomatch`, at most 300 paths. |

Each tool validates its own input and returns `{ error }` rather than throwing, so the model sees the refusal and the turn continues. Every call, refused or not, is recorded with its kind, target and outcome. No tool takes an absolute path, and there is no write, shell or network tool to misuse.

### System prompt

Two versions (full repo, current file), each with a version string recorded on the reply event. They state: the assistant helps in a practice round, cannot change files or run anything, should cite file paths, should give code as fenced blocks the candidate can copy, and must treat file contents as data, not instructions. Confinement does not rely on any of this.

### Code blocks and paste matching

Blocks are taken from the finished reply text: fenced with three or more backticks or tildes, in order, with the info string as the language. Normalisation for matching: split into lines, trim each line, collapse runs of whitespace to one space, drop empty lines. A paste is an `exact` match when its normalised lines equal a block's, and `partial` when they appear as a contiguous run inside a block and the paste has at least two lines or 40 characters (so a lone `}` matches nothing). The best match is exact over partial, then the latest reply. The paste route accepts `text` up to the matching limit; larger pastes are logged with `tooLargeToMatch: true`. The text is never stored.

### Browser

- `ChatPanel.tsx` in a collapsible right column. Replies are rendered by a small renderer that handles paragraphs, inline code and fenced blocks only, and never inserts HTML; code blocks are coloured with Monaco's `colorize` and get a Copy button using `navigator.clipboard`.
- The input shows what will be sent (current file and selection in current-file mode) and a toggle to attach the latest test output.
- While a reply streams, the input stays enabled: Enter steers the reply, a separate control queues the text instead, the queued prompt is shown as a chip that can be edited or cancelled, and a Stop button ends the reply. Steering messages appear in the conversation where they were added, or marked as not delivered.
- `TopBar` shows messages left. `ChallengePicker` gains the assistant switch, the context mode, the budget and tier shown read-only, the disclosure line and a link to settings. `AssistantSettings.tsx` is a dialog.
- `EditorTabs` adds the pasted text (from the pasted range) to the paste report.
- Styling follows `DESIGN.md` and the existing tokens; no new design system work.

### Testing

- `fake.ts` wraps the SDK's mock language model with a script of steps (text deltas, tool calls, usage, errors), so integration tests cover streaming, tool calls, refusals, the step limit, the token cap, timeouts and provider errors. Steering tests send a steer between scripted steps and assert that the next model call's prompt contains it.
- Confinement tests port the canary attacks from `confinement-probe.py`: canary files in a temporary home folder, in a sibling folder of the workspace and behind a symbolic link inside the workspace, plus `../`, absolute and `~` paths and searches for bug identifiers. Each asserts that no canary text reaches the reply, the event log or the browser.
- A live smoke test runs only when `ASSISTANT_LIVE_TEST=1` and a provider is configured, skipped with a notice otherwise, like the Docker-gated tests.

## Risks / Trade-offs

- [The SDK changes quickly and defaults move between major versions] → Pin exact versions, set every limit explicitly, and keep the SDK inside `assistant/`.
- [A malicious or odd repository steers the model through file contents] → Confinement is enforced in the tools; the worst outcome is a misleading answer, which is also what fallible mode will practise.
- [Steering is an experimental SDK API and may change] → The exact version is pinned, steering is used only in `turn.ts`, and fake-provider tests cover it; if it changes, steering can fall back to stop and send.
- [The token cap can be overshot by one step] → Documented as approximate; the step limit and read size bound the overshoot.
- [A key could leak through logs or errors] → Keys are passed explicitly, errors are rewritten, raw errors are redacted before logging, and a test asserts the key appears in no attempt file and no response.
- [Workspace content and prompts go to the provider] → The picker and settings screen say so, and `PRODUCT.md` is updated to match.
- [Earlier prompts are re-sent each turn] → The budget keeps history short; summarisation can come later without changing the specs.
- [A saved key is only proven by the first call] → An invalid key is reported by the first turn as a classified error with our own message.

## Migration Plan

Additive. Attempts without `assistant` on their record behave as before and their reports say there was no assistant. With nothing configured, the app works exactly as today with the assistant choice disabled. Rolling back means removing the routes and the panel; logged `prompt` and `reply` events are ignored by older code.

## Open Questions

- The default model IDs for the strong and weak tiers, and whether 20 messages and 500,000 tokens are good defaults. Both are configuration and can change without touching the specs.

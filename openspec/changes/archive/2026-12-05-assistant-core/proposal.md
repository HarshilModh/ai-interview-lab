# Proposal

## Why

Rehearse is a practice tool for rounds where an AI assistant is allowed, but there is no assistant yet, so a candidate can only practise the debugging half of the round. Two scorecard areas (prompt quality, checking the AI) and every later assistant feature (fallible mode, narrative) depend on prompts, replies and pastes being recorded, so the assistant comes first among the remaining milestones.

## What Changes

- **A read-only assistant in the IDE.** A chat panel on the right streams answers about the attempt's repository. Code in replies has a Copy button and no Apply button; the assistant cannot change any file.
- **Confinement by enforcement.** The server runs the tool loop and offers exactly three tools it implements itself: read a file, search file contents, and list files by pattern. Every path goes through the workspace path guard; `meta/`, the baseline, the challenge's `solution/` and `bugs/`, hidden folders and anything outside the workspace are unreachable whatever the model asks for.
- **Bring your own key, Gemini first.** Gemini through an API key from Google AI Studio. Keys are kept by the local server only: read from the environment or saved from a settings screen to a credentials file outside the repository and the attempts folder. They never reach the browser, the attempt folder or the session log.
- **Vercel AI SDK behind our own `AIProvider` interface.** The rest of the server depends only on `AIProvider`; the SDK is an implementation detail that can be replaced.
- **Assistant settings chosen at attempt start and frozen.** On or off; context mode *full repo* (tools available) or *current file* (no tools; the open file and selection are put in the prompt); a message budget; a model tier (strong or weak) mapped to model IDs in `.env`. Off is the default when no provider is configured, and the picker says why.
- **Limits.** A visible messages-left counter that disables the chat at zero; a token cap per attempt; one turn at a time, which the candidate can steer while it runs, or stop; a cap on tool steps per turn, on tool output size and on each model call's duration.
- **Steering, a queued prompt and Stop.** While a reply streams, a message from the candidate is added to the running reply at the next step boundary (the AI SDK's steering), one prompt can be queued for when the reply ends, and a Stop control ends the reply.
- **Telemetry.** New `prompt`, `steer` and `reply` events (text, context, tool calls, token usage, model). Pastes into the editor are matched against code blocks of earlier replies and the paste event records the match. Token totals are kept per attempt and shown in the chat panel.
- **Reports name the assistant.** The report states whether the round had an assistant and, if so, the provider, model, context mode and budget. Prompt quality and checking the AI stay not scored, now with the reason that their rules come in a later version.
- **A scripted fake provider** so every test is deterministic and none calls a real model.

Out of scope (later changes in milestone 4 and later milestones in `PLAN.md` section 11):

- The Claude API adapter and the opt-in `ClaudeCliProvider` (later milestone 4 changes).
- Gemini through Vertex AI with Google Cloud credentials. Dropped on 2026-12-02 in favour of AI Studio keys only; it can be added later as another `AIProvider` without changing the specs' behaviour.
- Scoring rules for prompt quality and checking the AI (a later milestone 4 change); judging explanations (milestone 4 or 7).
- An estimated cost in currency: token counts only, since prices change and are not maintained here.
- Round templates and the round setup screen, fallible mode and planted flaws (milestone 6); narrative and replay (milestone 7).
- A managed or hosted assistant using the project's own key, trial proxies, accounts and billing (hosted phase, section 12).
- Agent frameworks and any write, shell or network tool for the assistant.

Implements `PLAN.md` section 11 milestone 4 (first part), using section 7 ("Read-only and confined, by enforcement" for `ApiProvider`, and "Handicaps"), the chat in section 10, the `prompt`, `reply` and `paste` events in section 9, and the "Assistant" checks in section 14 except the fallible-round check.

## Capabilities

### New Capabilities

- `assistant`: the read-only chat assistant: providers and credentials, the confined tool loop, context modes, message budget, token cap and limits, streaming replies, steering and stopping a reply, conversation history and the chat panel's behaviour.

### Modified Capabilities

- `attempt-workspace`: an attempt records its assistant settings at start, and they cannot change afterwards.
- `session-log`: prompt, steer and reply events; paste events carry the match against earlier replies; the browser may send pasted text for matching, which is not stored.
- `practice-ide`: assistant choice when starting an attempt, the chat panel with Copy, Stop, steering and a queued prompt, the messages-left counter, and the assistant settings screen for keys.
- `scorecard`: the report states the assistant used; the reason prompt quality and checking the AI are not scored depends on whether the round had an assistant.

## Impact

- Server: new `assistant/` folder (`AIProvider.ts`, Gemini provider, fake provider, `tools.ts`, `loop.ts`, `credentials.ts`, `matching.ts`, system prompt); routes in `app.ts`; `attempts.ts` and `store/Store.ts` (assistant settings and token totals on the attempt record); `config.ts` (model tiers, budget and caps from the environment, loading `.env`); `grading/scorecard.ts` and `grading/report.ts`.
- Web: new `ChatPanel` and `AssistantSettings` components, `ChallengePicker` (assistant choice), `TopBar` (messages left), `App.tsx` layout (right panel), `api.ts`, paste reporting in the editor.
- New dependencies in `server`: `ai` and `@ai-sdk/google` (with their peer dependency `zod`), pinned to exact versions.
- `.env.example` documents the variables; `.env` is already ignored by git.
- `PLAN.md` section 7 is updated: Gemini through an API key, and the Vercel AI SDK sits behind `AIProvider`.
- `PRODUCT.md` principle 4 ("nothing leaves the candidate's machine") is reworded: with the assistant on, prompts and the files the assistant reads go to the provider the candidate configured, and the interface says so.

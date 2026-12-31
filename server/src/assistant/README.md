# The assistant (server side)

A read-only AI chat for the candidate during an attempt. It can read the attempt's
repository through three tools and answer in text. It cannot change anything.

This folder is built in steps (the OpenSpec change `assistant-core`). The server side
is complete as of group 4; the browser's chat panel arrives in group 7.

## The idea in one picture

```
 candidate types a prompt
          |   POST /api/attempts/:id/assistant/turns
          v
   [ turn.ts ]  checks (active? budget? cap? one at a time?)
          |      logs `prompt`, builds messages (prompt.ts),
          |      streams the reply, logs `reply` (with code blocks from codeBlocks.ts)
          |
          |  "give me the provider"
          v
   [ AIProvider ]  select.ts -> AIProvider.ts
          |
          +--> providers/gemini.ts   real Gemini, using the API key from credentials.ts
          +--> providers/claude.ts   real Claude (Anthropic API key, through @ai-sdk/anthropic)
          +--> providers/fake.ts     scripted answers, used only by tests
          |
   the model may answer with text, or ask for a tool:
          |
          v
   [ tools.ts ]  read_file / search / list_files
          |        every path goes through guard() first
          v
   the attempt's workspace folder (and nothing else)
```

## The files

| File | What it is for |
|---|---|
| `AIProvider.ts` | The small interface every provider fulfils: "are you usable?" and "give me the model for this tier". |
| `credentials.ts` | Local mode: finds each provider's API key (environment first, then a private file in the home folder); saves and removes the saved keys. |
| `../accounts/accountKeys.ts` | Hosted mode: the keys of one account, encrypted in the database. Nothing from `credentials.ts` is used there. |
| `providers/gemini.ts` | The real provider. Passes the key to the Gemini SDK explicitly. |
| `providers/claude.ts` | The second real provider. Passes the key to the Anthropic adapter explicitly and sends effort and thinking options with every step. |
| `providers/fake.ts` | A scripted pretend model so tests never call a real one. |
| `select.ts` | The provider registry: every provider, and the default for a new attempt. An attempt records every usable provider at its start and each prompt names the one that answers. Re-checked on every request. |
| `tools.ts` | The three read-only tools and the gatekeeper (`guard`) that keeps them inside the workspace. |
| `attemptSettings.ts` | The assistant settings fixed when an attempt starts, the one-turn-at-a-time lock, and what the browser may see (messages left, tokens used). |
| `prompt.ts` | The system prompts (with version strings): the guide style for each mode, the proposes style of the untrusted round, and how each turn's messages are put together. |
| `fallible.ts` | Planted flaws: the seeded draw per prompt, the directive added on a drawn turn, the `TrailerFilter` that keeps the hidden trailer out of the stream, the strict trailer parser, and the trackable check. |
| `turn.ts` | One full turn: checks, the `prompt` event, the draw (fallible rounds), streaming, limits, the `planted-flaw` and `reply` events. |
| `codeBlocks.ts` | Finds the fenced code blocks in a reply and matches pasted text against them. |
| `providerErrors.ts` | Sorts provider failures into seven kinds with our own messages, and masks the key in console logs. |
| `conversation.ts` | Rebuilds the chat from the session log (for reloads and restarts). |
| `keySettings.ts` | The settings screen's server side: each provider's status, save or remove each provider's key. Never returns a key. |

## The routes

| Route | What it does |
|---|---|
| `POST /api/attempts` with `assistant: { enabled, context }` | Starts an attempt with the assistant on or off. |
| `POST /api/attempts/:id/assistant/turns` | One prompt; the reply streams back as `start`, `text`, `tool`, `steer`, then `done` or `error`. |
| `POST /api/attempts/:id/assistant/turns/current/steer` | While a reply streams: add `{ text }` to it at the next step boundary. Answers `202 { id }`; the outcome (delivered, or not and why) arrives as a `steer` event on the turn's stream. |
| `POST /api/attempts/:id/assistant/turns/current/stop` | While a reply streams: end it now, keeping what was produced. |
| `GET /api/attempts/:id/assistant/conversation` | The conversation so far. |
| `POST /api/attempts/:id/events` with `type: "paste"` and `text` | Not an assistant route, but it uses `codeBlocks.ts`: the pasted text (up to 50,000 characters) is matched against earlier replies' blocks and the paste event logs `match` (reply event number, block, exact or partial, or null) or `tooLargeToMatch`. The text is never stored. |
| `GET /api/assistant/settings` | Each provider: usable? where is its key from? models. The default provider and defaults. |
| `PUT` / `DELETE /api/assistant/settings/gemini-key` and `/claude-key` | Save or remove that provider's key (refused when it comes from the environment). |

## How a turn can end

`complete`, `step-limit` (8 tool steps), `token-cap`, `timeout` (60 s per model call,
180 s per turn), `client-gone` (the browser left), `stopped` (the candidate pressed Stop)
or `provider-error`. A message is charged only when the candidate got some reply text.

## Steering

Uses the AI SDK's experimental steering (`experimental_createSteering`, in `turn.ts` only).
A steer reaches the model at the next step boundary; if the model was about to finish,
the run takes one more step for it. A steer the run can't take any more (finished, hit a
limit, stopped) is "not delivered": it never reaches the model and costs nothing, and the
browser can offer it as the next prompt. A delivered steer costs one message when reply
text follows it. Each steer is logged as a `steer` event with `atChar` (how much reply text
came before it), so later turns and the rebuilt chat put it back in the right place.

## Planted flaws (fallible rounds)

Only a template with a fallible rate above 0 (and the proposes style) plants flaws.

1. Before the model is called, `drawFlaw` decides from the attempt's seed and the prompt's position whether this prompt is drawn, and which kind of flaw to ask for. Steering messages never draw.
2. A drawn turn's system prompt gets `flawDirective(kind)`: make one part of any proposed change subtly wrong, never say so, and end with `[[[FLAW]]]{json}[[[/FLAW]]]`.
3. The turn's text runs through a `TrailerFilter`: the trailer never reaches the browser, the reply event's text and blocks, or the next turn's history. Undrawn turns are not filtered, so marker text read from a file plants nothing.
4. A readable trailer becomes a `planted-flaw` event, written before the reply event. The reply event records `flawRequested`. The rate, cap and draw are never logged or sent to the browser.
5. After the end, `grading/flaws.ts` classifies each flaw from the log, the snapshots and the final files, and the scorecard (rules version 3) and the report use the result.

## The report's narrative (`../narrative/`)

The one other place a provider is called. After an attempt has ended, the candidate can ask for
a narrative of their report (`GET` / `POST /api/attempts/:id/narrative`). Nothing else calls it.

- **What is sent:** the report's scorecard, band, ticket outcomes, suggestions and signals, and a
  numbered one-line summary of each logged event. That includes the candidate's prompts and
  terminal commands (cut short, with anything shaped like a key masked), and each explanation
  they gave with the reference fix in words, which the model judges it by. No file content, no
  snapshot, no key, no fallible round's rate or cap, no planted flaw's code.
- **Which provider:** the round's, if it is still usable; otherwise the default usable one, also
  for a round that had no assistant. The strong model.
- **Cost:** one paid call on the candidate's own key each time they write or rewrite. Input grows
  with the length of the session; the reply is capped at 8,000 tokens and is usually far shorter.
  It does not count against the attempt's message budget or token cap, which belong to the round.
- **Files:** `input.ts` (what is sent), `write.ts` (the prompt, the call and the checks),
  `service.ts` (the two routes, one request per attempt at a time).

## Rules to keep in mind

1. **Confinement is enforced in code**, in `tools.ts`, never by asking the model nicely.
2. **The key never leaves the server.** The browser only learns where it came from, and
   console logs are redacted.
3. **No write, run or network tool exists.** Adding one would break the promise that the
   assistant is read-only, so it needs a change to the spec first.
4. **Nothing outside this folder imports the AI SDK** (apart from the test helpers), so the SDK can be replaced.

## Where the tests are

`server/test/`: `credentials.test.ts`, `providers.test.ts`, `fakeProvider.test.ts`,
`tools.test.ts`, `confinement.test.ts` (the attacks that try to read secrets),
`prompt.test.ts`, `codeBlocks.test.ts`, `providerErrors.test.ts`, `fallible.test.ts`,
`assistant.api.test.ts` (every route end to end, with the fake model and no Docker), and
`fallible.api.test.ts` (planting over HTTP with the fake model).

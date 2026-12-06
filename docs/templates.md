# Round templates

A round template fixes the rules of a round: the time limit and the assistant. A challenge supplies the code. Any template can be used with any challenge whose mode it fits.

Templates are JSON files in `templates/` (or the folder named by `TEMPLATES_DIR`). The server checks every file when it starts. One bad file stops the server with a message that names the file and the field; nothing is skipped silently.

## Fields

```json
{
  "id": "bugfix-untrusted-assistant",
  "name": "Bug-fix, untrusted assistant",
  "summary": "Fix the bugs with an assistant that proposes changes. Some of its answers may be subtly wrong.",
  "mode": "bugfix",
  "timeLimitMin": 60,
  "assistant": {
    "enabled": true,
    "locked": true,
    "context": "full-repo",
    "messageBudget": 20,
    "modelTier": "strong",
    "style": "proposes",
    "fallibleRate": 0.3,
    "maxPlantedFlaws": 3
  }
}
```

| Field | Meaning |
|---|---|
| `id` | Lower-case letters, digits and dashes. Must equal the file name without `.json`. |
| `name`, `summary` | What the setup screen shows. No company names. |
| `mode` | `bugfix`, `staged` or `any`. A template starts only on a challenge of its mode; `any` fits every challenge. |
| `timeLimitMin` | Minutes, or `null` for no timer. A timed round shows a countdown and finishes by itself when time runs out. With `null`, Time management is not scored. |
| `assistant.enabled` | Whether the round has an assistant. |
| `assistant.locked` | `true`: the candidate cannot change on/off, context, budget or tier (only the provider, which follows their keys). The server enforces it. `false`: the values below are defaults the candidate may change (free practice). |
| `assistant.context` | `full-repo` or `current-file`. |
| `assistant.messageBudget` | A whole number from 1 to the configured maximum, `null` for no limit, or absent for the configured default. |
| `assistant.modelTier` | `strong` or `weak`. A locked tier is fixed for every prompt: the chat hides the model menu and the server refuses another tier. |
| `assistant.style` | `guide` (default): explains and hints, never writes the fix. `proposes`: may show a proposed change as a short code block. |
| `assistant.fallibleRate` | From 0 (default) to 1: the chance per prompt that the reply is asked to contain one planted flaw. |
| `assistant.maxPlantedFlaws` | The most flaws planted in one attempt. Required when the rate is above 0. |

`bugCount` and `explainStep` are not template fields: the challenge sets how many bugs are drawn, and every finished round has the explain step.

## Rules the server checks

- Unknown fields are refused, in the file and in `assistant`.
- A locked template with the assistant on must give `context`, `messageBudget` and `modelTier`.
- A rate above 0 needs the assistant on, `locked: true`, `style: "proposes"` and `maxPlantedFlaws`.
- The id must equal the file name, and no two files may share an id.

## What the browser learns

`GET /api/templates` returns each template's rules in words and whether its assistant may be wrong, plus whether it can start now (a locked template with an assistant needs a usable provider; a staged template needs a staged challenge). It never returns the rate, the cap or anything about the draw. The setup card and the chat say one of two sentences:

- rate above 0: "In this round the assistant may sometimes give a plausible but wrong answer. It will not say when."
- otherwise: "The assistant is not made to give wrong answers in this round, but any AI can be wrong."

After the attempt ends, the report shows the planted flaws and what became of each one.

## The five shipped templates

| Template | Mode | Time | Assistant | May be wrong |
|---|---|---|---|---|
| `bugfix-open-assistant` | bugfix | 60 min | Full repo, no message limit, strong model, guide, locked | No |
| `bugfix-limited-assistant` | bugfix | 60 min | Current file only, 15 messages, weak model, guide, locked | No |
| `bugfix-untrusted-assistant` | bugfix | 60 min | Full repo, 20 messages, strong model, proposes, locked | Yes (rate 0.3, at most 3 flaws) |
| `staged-build` | staged | 45 min | Full repo, 20 messages, strong model, guide, locked | No; unavailable until a staged challenge exists |
| `free-practice` | any | No timer | Off by default; the candidate chooses everything | No |

## Adding a template

1. Copy a shipped file in `templates/` to `<new-id>.json` and set `id` to the same name.
2. Change the fields. Keep the summary short and plain, and name no company.
3. Restart the server. If the file is wrong, the server stops and prints the file and field.
4. To try a fallible round cheaply, point `TEMPLATES_DIR` at a folder holding a copy with `"fallibleRate": 1` and run `scripts/assistant-live-check.mjs` (see its header).

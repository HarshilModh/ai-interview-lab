#!/usr/bin/env bash
# Probe which parts of the user's config a headless claude run still loads.
# Usage: probe-isolation.sh <workspace> <label> [extra claude flags...]
# Prints init-event counts and whether the personal CLAUDE.md leaked
# (the probe asks about the word "graphify", which is in ~/.claude/CLAUDE.md).
set -u
WS="$1"; LABEL="$2"; shift 2
OUT="$(mktemp)"
( cd "$WS" && claude -p 'Does your context mention the word "graphify"? Answer YES or NO only. Do not use any tools.' \
    --output-format stream-json --verbose --max-turns 2 "$@" < /dev/null > "$OUT" 2>"$OUT.err" )
echo "exit=$? label=$LABEL"
python3 - "$OUT" <<'PY'
import json, sys
init = None; text = ""; cost = None
for l in open(sys.argv[1]):
    d = json.loads(l)
    if d["type"] == "system" and d.get("subtype") == "init": init = d
    if d["type"] == "assistant":
        for c in d["message"]["content"]:
            if c["type"] == "text": text += c["text"]
    if d["type"] == "result": cost = d.get("total_cost_usd")
if init:
    n = lambda k: len(init.get(k) or [])
    print(f'  tools={n("tools")} mcp={n("mcp_servers")} slash={n("slash_commands")} skills={n("skills")} plugins={n("plugins")} perm={init.get("permissionMode")}')
else:
    print("  no init event")
print(f'  answer={text.strip()[:80]!r} cost=${cost}')
PY
sed -n '1,3p' "$OUT.err" | cut -c1-200

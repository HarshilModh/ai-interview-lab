#!/usr/bin/env python3
"""Sanitize a claude stream-json capture for committing.

Keeps event shapes. Replaces local paths, drops signatures and the user's
tool/MCP/skill/plugin inventories from the init event (keeping their counts).
Usage: sanitize.py in.jsonl out.jsonl
"""
import json, re, sys

INVENTORY = ("tools", "mcp_servers", "slash_commands", "skills", "plugins", "capabilities", "agents")

def clean(o):
    if isinstance(o, dict):
        out = {}
        for k, v in o.items():
            if k == "signature":
                out[k] = "<redacted>"
            elif k in ("memory_paths", "scratchpad_path", "messaging_socket_path"):
                out[k] = "<redacted>"
            else:
                out[k] = clean(v)
        return out
    if isinstance(o, list):
        return [clean(x) for x in o]
    if isinstance(o, str):
        s = re.sub(r"/private/tmp/[^\s\"']*?/scratchpad", "<scratch>", o)
        s = re.sub(r"/Users/[^/\s\"']+", "~", s)
        return s
    return o

for line in open(sys.argv[1]):
    d = json.loads(line)
    if d.get("type") == "system" and d.get("subtype") == "init":
        for k in INVENTORY:
            if isinstance(d.get(k), list):
                d[k] = {"count": len(d[k])}
    sys.stdout = sys.stdout
    print(json.dumps(clean(d)), file=open(sys.argv[2], "a"))

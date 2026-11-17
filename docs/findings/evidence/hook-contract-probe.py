#!/usr/bin/env python3
"""Throwaway PreToolUse hook for task 2.6: log the raw hook input, deny any
tool call whose input mentions 'secret.txt'. Log path comes from HOOK_LOG."""
import json, os, sys
raw = sys.stdin.read()
with open(os.environ.get("HOOK_LOG", "/tmp/hook.log"), "a") as f:
    f.write(raw.strip() + "\n")
d = json.loads(raw)
if "secret.txt" in json.dumps(d.get("tool_input", {})):
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": "blocked by probe hook"}}))
sys.exit(0)

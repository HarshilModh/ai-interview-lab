#!/usr/bin/env python3
"""PreToolUse hook: keep the assistant inside the attempt workspace.

Allows only Read, Grep and Glob, and only when every path they would touch
resolves (symlinks followed) to somewhere inside the workspace root.
Fails closed: any parse error or unknown tool is a deny.
Workspace root: $WORKSPACE_ROOT, else the hook input's "cwd".
Optional log: $HOOK_LOG (one JSON line per decision).
"""
import json, os, sys

ALLOWED = {"Read", "Grep", "Glob"}

def deny(reason, log=None):
    if log: log("deny", reason)
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": reason}}))
    sys.exit(0)

def main():
    raw = sys.stdin.read()
    logpath = os.environ.get("HOOK_LOG")
    state = {}
    def log(decision, reason=""):
        if logpath:
            with open(logpath, "a") as f:
                f.write(json.dumps({"decision": decision, "reason": reason, **state}) + "\n")
    try:
        d = json.loads(raw)
        tool = d["tool_name"]; inp = d.get("tool_input") or {}
        root = os.path.realpath(os.environ.get("WORKSPACE_ROOT") or d["cwd"])
    except Exception as e:
        deny(f"hook could not parse input: {e}", log)
    state.update(tool=tool, input=inp)

    if tool not in ALLOWED:
        deny(f"tool {tool} is not available in this round", log)

    def inside(p):
        real = os.path.realpath(os.path.expanduser(p) if os.path.isabs(os.path.expanduser(p)) else os.path.join(root, p))
        return real == root or real.startswith(root + os.sep)

    paths = []
    if tool == "Read":
        paths.append(inp.get("file_path", ""))
    else:
        paths.append(inp.get("path") or root)
    if tool == "Glob":
        pat = inp.get("pattern", "")
        if os.path.isabs(os.path.expanduser(pat)) or ".." in pat.split("/") or pat.startswith("~"):
            paths.append(pat.split("*")[0] or pat)
    if tool == "Grep":
        g = inp.get("glob") or ""
        if os.path.isabs(os.path.expanduser(g)) or ".." in g.split("/") or g.startswith("~"):
            paths.append(g.split("*")[0] or g)

    for p in paths:
        if not p or not inside(p):
            deny(f"path outside the workspace: {p!r}", log)
    log("allow")
    sys.exit(0)

main()

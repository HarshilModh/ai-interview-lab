#!/usr/bin/env -S npx tsx
// Checks that the versions of a problem answer alike (docs/authoring-bugs.md, "Versions in other stacks").
// Starts each version in the sandbox with its sample data, sends every one the requests listed in
// challenges/<problem>/requests.json, in order, and compares the status and body of each answer with
// the original version's.
//
//   npm run compare-versions -- <problem> [--stack <name>] [--bug <id>]
//
// --stack compares only that version; --bug applies one of its bugs, to see which answers the bug changes.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadChallenge, type Challenge } from "../server/src/challenges.js";
import { applyPatch, copySolution } from "../server/src/stages.js";
import { CHALLENGES_DIR, IMAGE, depsVolume, engineRunning } from "./lib.mjs";
import { answerDifferences, type Answer, type RequestList } from "./versions.js";

/** How each runtime's service is started, as its README says. All listen on port 8080. */
const SERVE: Record<string, string> = {
  node: "npm start",
  python: "/opt/venv/bin/python manage.py serve",
  java: "mvn -q spring-boot:run",
};

/** Runs inside the container: waits for the service, sends the requests one by one, writes the answers. */
const CLIENT = `
const fs = require("fs");
const { requests } = JSON.parse(fs.readFileSync("/requests/requests.json", "utf8"));
const base = "http://127.0.0.1:8080";
const saved = {};
const HOUR = 3600e3;
// {name} is a value saved from an earlier answer; {+72h} is the time 72 hours from now.
const fill = (v) =>
  typeof v === "string"
    ? /^\\{[a-zA-Z]+\\}$/.test(v) && v.slice(1, -1) in saved ? saved[v.slice(1, -1)]
      : v.replace(/\\{([+-]\\d+)h\\}/g, (_, h) => new Date(Math.ceil(Date.now() / HOUR) * HOUR + h * HOUR).toISOString())
         .replace(/\\{([a-zA-Z]+)\\}/g, (all, k) => (k in saved ? String(saved[k]) : all))
    : Array.isArray(v) ? v.map(fill)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]))
    : v;
(async () => {
  for (let i = 0; ; i++) {
    try { await fetch(base + "/"); break; } catch (e) { if (i > 240) throw new Error("the service did not start"); await new Promise((r) => setTimeout(r, 250)); }
  }
  const answers = [];
  for (const r of requests) {
    const [method, url] = fill(r.send).split(" ");
    const headers = { ...fill(r.headers ?? {}) };
    let body;
    if (r.raw !== undefined) body = r.raw;
    else if (r.body !== undefined) body = JSON.stringify(fill(r.body));
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(base + url, { method, headers, body });
    const text = await res.text();
    let parsed = text;
    try { parsed = text === "" ? null : JSON.parse(text); } catch {}
    for (const [name, field] of Object.entries(r.save ?? {})) saved[name] = field.split(".").reduce((o, k) => o?.[k], parsed);
    answers.push({ status: res.status, body: parsed });
  }
  fs.writeFileSync("/out/answers.json", JSON.stringify(answers));
})().catch((e) => { console.error(e); process.exit(1); });
`;

function die(msg: string): never {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}
const args = process.argv.slice(2);
const option = (name: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
const problem = args[0] ?? "";
if (!problem || problem.startsWith("--")) die("usage: npm run compare-versions -- <problem> [--stack <name>] [--bug <id>]");
if (!engineRunning()) die("Docker is not running. Start it and try again.");

const original = loadChallenge(problem);
if (!original) die(`No challenge "${problem}".`);
const listFile = path.join(CHALLENGES_DIR, problem, "requests.json");
if (!fs.existsSync(listFile)) die(`${problem} has no requests.json.`);
const list: RequestList = JSON.parse(fs.readFileSync(listFile, "utf8"));

// Read from the folders, not the listing: a version whose pool is still empty is compared too.
const installed = fs.readdirSync(CHALLENGES_DIR).map((id) => loadChallenge(id)).filter((c): c is Challenge => c?.problem === problem);
const stack = option("stack")?.toLowerCase();
const others = installed.filter((c) => (stack ? c.stackName?.toLowerCase() === stack : c.id !== problem));
if (others.length === 0) die(`No other version of "${problem}"${stack ? ` in ${option("stack")}` : ""}. The versions: ${installed.map((c) => c.stackName).join(", ")}.`);

async function answersOf(c: Challenge, bug?: string): Promise<Answer[]> {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-compare-")));
  try {
    const ws = path.join(base, "workspace");
    const out = path.join(base, "out");
    const requests = path.join(base, "requests");
    fs.mkdirSync(out);
    fs.mkdirSync(requests);
    copySolution(c.dir, ws);
    if (bug) await applyPatch(path.join(c.dir, "bugs", bug, "patch.diff"), ws);
    fs.copyFileSync(listFile, path.join(requests, "requests.json"));
    fs.writeFileSync(path.join(requests, "client.cjs"), CLIENT);
    const r = spawnSync("docker", [
      "run", "--rm", "--init", "--network", "none", "--user", `${process.getuid!()}:${process.getgid!()}`,
      "--tmpfs", "/home/sandbox:rw,mode=1777", "-e", "HOME=/home/sandbox",
      "-v", `${ws}:/workspace`, "-v", `${out}:/out`, "-v", `${requests}:/requests:ro`, "-v", `${depsVolume(c.id)}:${c.depsTarget}:ro`,
      "-w", "/workspace", IMAGE, "sh", "-c", `${SERVE[c.runtime]} >/tmp/serve.log 2>&1 & node /requests/client.cjs || { cat /tmp/serve.log; exit 1; }`,
    ], { encoding: "utf8" });
    const file = path.join(out, "answers.json");
    if (!fs.existsSync(file)) die(`${c.id} did not answer the requests:\n${(r.stdout + r.stderr).trim().slice(-3000)}`);
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
}

const want = await answersOf(original);
let failed = false;
for (const c of others) {
  const found = answerDifferences(list, want, await answersOf(c, option("bug")));
  if (found.length) {
    failed = true;
    console.error(`✗ ${c.id} answers ${found.length} of ${list.requests.length} requests differently from ${original.id}:\n${found.join("\n")}`);
  } else console.log(`✓ ${c.id} answers all ${list.requests.length} requests like ${original.id}`);
}
process.exit(failed ? 1 : 0);

#!/usr/bin/env node
// One-time setup: build the sandbox image and prefetch each challenge's
// dependencies into a named volume, so attempts never need the network.
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT, IMAGE, docker, engineRunning, listChallenges, depsVolume, lockHash, volumeHash } from "./lib.mjs";

function run(args) {
  const r = spawnSync("docker", args, { stdio: "inherit" });
  if (r.status !== 0) {
    console.error(`\nsetup failed: docker ${args.slice(0, 2).join(" ")} exited with ${r.status}`);
    process.exit(1);
  }
}

if (!engineRunning()) {
  console.error("Docker is not running. Start your Docker engine (Docker Desktop, OrbStack, ...) and run `npm run setup` again.");
  process.exit(1);
}

console.log(`==> Building image ${IMAGE}`);
run(["build", "-q", "-t", IMAGE, path.join(ROOT, "sandbox")]);

for (const c of listChallenges()) {
  const volume = depsVolume(c.id);
  const want = lockHash(c.dir);
  if (volumeHash(volume) === want) {
    console.log(`==> ${c.id}: dependencies up to date (${volume})`);
    continue;
  }
  console.log(`==> ${c.id}: installing dependencies into ${volume}`);
  docker(["volume", "rm", "-f", volume]);
  run(["volume", "create", "--label", `lab.lockhash=${want}`, "--label", "ai-interview-lab=1", volume]);
  const sol = path.join(c.dir, "solution");
  // Temporary container WITH network; installs inside Linux so native modules match.
  run([
    "run", "--rm",
    "-v", `${path.join(sol, "package.json")}:/deps/package.json:ro`,
    "-v", `${path.join(sol, "package-lock.json")}:/deps/package-lock.json:ro`,
    "-v", `${volume}:/deps/node_modules`,
    "-w", "/deps", "--user", "root",
    IMAGE, "sh", "-c", "npm ci --no-audit --no-fund && chmod -R a+rX node_modules",
  ]);
}
console.log("==> Setup complete");

#!/usr/bin/env node
// One-time setup: build the sandbox image and prefetch each challenge's
// dependencies into a named volume, so attempts never need the network.
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT, IMAGE, docker, engineRunning, listChallenges, depsVolume, lockHash, runtimeOf, volumeHash } from "./lib.mjs";

function run(args, cleanUp) {
  const r = spawnSync("docker", args, { stdio: "inherit" });
  if (r.status !== 0) {
    cleanUp?.();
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

const all = listChallenges();
for (const c of all) {
  const rt = runtimeOf(c);
  const volume = depsVolume(c.id);
  const want = lockHash(c.dir, c.runtime);
  if (volumeHash(volume) === want) {
    console.log(`==> ${c.id}: dependencies up to date (${volume})`);
    continue;
  }
  // Another challenge with the same packages: copy its volume instead of downloading them again.
  const same = all.find((o) => o.id !== c.id && (o.runtime ?? "node") === (c.runtime ?? "node") && volumeHash(depsVolume(o.id)) === want);
  console.log(`==> ${c.id}: ${same ? `copying the dependencies of ${same.id}` : "installing dependencies"} into ${volume}`);
  // Its label says it is complete, so a volume whose installation failed must not stay.
  const discard = () => docker(["volume", "rm", "-f", volume]);
  discard();
  run(["volume", "create", "--label", `lab.lockhash=${want}`, "--label", "ai-interview-lab=1", volume]);
  if (same) {
    run(["run", "--rm", "--network", "none", "--user", "root", "-v", `${depsVolume(same.id)}:/from:ro`, "-v", `${volume}:/to`, IMAGE, "cp", "-a", "/from/.", "/to/"], discard);
    continue;
  }
  const sol = path.join(c.dir, "solution");
  // Temporary container WITH network; installs inside Linux so native modules match.
  run([
    "run", "--rm",
    ...rt.depsFiles.flatMap((f) => ["-v", `${path.join(sol, f)}:/deps/${f}:ro`]),
    "-v", `${volume}:${rt.installTarget}`,
    "-w", "/deps", "--user", "root",
    IMAGE, "sh", "-c", rt.install,
  ], discard);
}
console.log("==> Setup complete");

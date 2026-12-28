// Shared helpers for setup and verify scripts (plain Node, no dependencies).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const IMAGE = process.env.SANDBOX_IMAGE ?? "interview-sandbox";
/** Must match imageVersion in server/src/config.ts and the label in sandbox/Dockerfile. */
export const IMAGE_VERSION = 4;
export const CHALLENGES_DIR = path.join(ROOT, "challenges");

/** Folders never copied out of a solution. Must match HIDDEN in server/src/protected.ts. */
export const HIDDEN = new Set(["node_modules", ".git", ".lab", "__pycache__", ".pytest_cache", "target"]);

/** fs.cpSync filter that leaves hidden folders out. */
export const notHidden = (src) => !HIDDEN.has(path.basename(src));

export function docker(args, opts = {}) {
  return spawnSync("docker", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
}

export function engineRunning() {
  const r = docker(["info", "--format", "{{.ServerVersion}}"]);
  return r.status === 0 && r.stdout.trim() !== "";
}

/**
 * Per-language dependency handling. depsFiles, hashTag and depsTarget mirror
 * RUNTIMES in server/src/runtimes.ts (the lock hashes must agree).
 * `install` is the shell command setup runs as root, with network, in a
 * container where each depsFile is at /deps/<file> and the volume is mounted
 * at depsTarget.
 */
export const RUNTIMES = {
  node: {
    depsFiles: ["package.json", "package-lock.json"],
    depsTarget: "/workspace/node_modules",
    // Installs into /deps/node_modules, where the volume is mounted for setup.
    installTarget: "/deps/node_modules",
    install: "cd /deps && npm ci --no-audit --no-fund && chmod -R a+rX node_modules",
  },
  python: {
    depsFiles: ["requirements.txt"],
    hashTag: "python-venv-1",
    depsTarget: "/opt/venv",
    installTarget: "/opt/venv",
    // Every package pinned with its hash; the venv lives where attempts mount it,
    // so the scripts' #! lines are right.
    install:
      "python3 -m venv /opt/venv" +
      " && /opt/venv/bin/pip install --no-cache-dir --disable-pip-version-check --no-input --require-hashes -r /deps/requirements.txt" +
      " && chmod -R a+rX /opt/venv",
  },
  java: {
    depsFiles: ["pom.xml"],
    hashTag: "java-m2-1",
    depsTarget: "/opt/m2",
    installTarget: "/opt/m2",
    // Maven picks some packages only while it runs a goal, so a small application is built,
    // tested and packaged with the challenge's pom.xml. Then the test classpath is written
    // down, for scored runs, which do not use Maven. MAVEN_ARGS would turn the network off.
    install: [
      "set -e; unset MAVEN_ARGS",
      "mkdir -p /tmp/app/src/main/java/app /tmp/app/src/test/java/app && cp /deps/pom.xml /tmp/app/ && cd /tmp/app",
      `echo 'package app; @org.springframework.boot.autoconfigure.SpringBootApplication public class App { public static void main(String[] a) { org.springframework.boot.SpringApplication.run(App.class, a); } }' > src/main/java/app/App.java`,
      `echo 'package app; class AppTest { @org.junit.jupiter.api.Test void runs() {} }' > src/test/java/app/AppTest.java`,
      `mvn="mvn -B -q -ntp --strict-checksums -Dmaven.repo.local=/opt/m2/repository"`,
      "$mvn package",
      "$mvn dependency:tree dependency:build-classpath -Dmdep.outputFile=/opt/m2/classpath -Dmdep.includeScope=test > /dev/null",
      "$mvn spring-boot:help > /dev/null",
      "test -s /opt/m2/classpath",
      "chmod -R a+rX /opt/m2",
    ].join("\n"),
  },
};

/** A challenge's runtime entry: node when it declares none. */
export function runtimeOf(challenge) {
  const name = challenge.runtime ?? "node";
  if (!Object.hasOwn(RUNTIMES, name)) throw new Error(`challenge ${challenge.id}: unknown runtime ${JSON.stringify(name)}`);
  return RUNTIMES[name];
}

export function listChallenges() {
  if (!fs.existsSync(CHALLENGES_DIR)) return [];
  return fs
    .readdirSync(CHALLENGES_DIR)
    .filter((d) => fs.existsSync(path.join(CHALLENGES_DIR, d, "challenge.json")))
    .map((id) => ({
      id,
      dir: path.join(CHALLENGES_DIR, id),
      ...JSON.parse(fs.readFileSync(path.join(CHALLENGES_DIR, id, "challenge.json"), "utf8")),
    }));
}

export function depsVolume(challengeId) {
  return `lab-deps-${challengeId}`;
}

/** Hash of the dependency manifest; the volume is rebuilt when it changes. Must match server/src/challenges.ts. */
export function lockHash(challengeDir, runtime = "node") {
  const rt = RUNTIMES[runtime];
  const h = createHash("sha256");
  if (rt.hashTag) h.update(rt.hashTag);
  for (const f of rt.depsFiles) {
    h.update(fs.readFileSync(path.join(challengeDir, "solution", f)));
  }
  return h.digest("hex").slice(0, 16);
}

export function volumeHash(volume) {
  const r = docker(["volume", "inspect", "-f", '{{index .Labels "lab.lockhash"}}', volume]);
  return r.status === 0 ? r.stdout.trim() : null;
}

/** True when the image exists and was built at the version this code needs. */
export function imageCurrent() {
  const r = docker(["image", "inspect", "--format", '{{index .Config.Labels "lab.image.version"}}', IMAGE]);
  return r.status === 0 && Number(r.stdout.trim()) >= IMAGE_VERSION;
}

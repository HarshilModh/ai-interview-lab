import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Template } from "e2b";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listChallenges, packagesOf } from "../src/challenges.js";
import { ROOT } from "../src/config.js";
import { CANDIDATE_ENV, describeImage, imageName, prepareContext, TOOLS, type ImagePlan } from "../src/sandbox/cloudImage.js";

// `npm run setup:hosted` with a stand-in for the cloud service. No key, no network.

const { buildMissing, imagePlans }: any = await import(path.join(ROOT, "scripts/setup-hosted.ts"));
const plans: ImagePlan[] = imagePlans();
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "lab-setup-")));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

function service(opts: { ways?: Record<string, string[]>; fail?: string } = {}) {
  const images = new Set<string>();
  const built: string[] = [];
  let now = 0;
  const s = {
    images, built, most: 0,
    /** How many had been finished when each build began. */
    finishedBefore: [] as number[],
    exists: async (n: string) => images.has(n),
    build: async (p: ImagePlan) => {
      s.finishedBefore.push(images.size);
      s.most = Math.max(s.most, ++now);
      await new Promise((r) => setTimeout(r, 5));
      now--;
      if (p.name === opts.fail) throw new Error("the build failed");
      built.push(p.name);
      images.add(p.name);
    },
    waysToRoot: async (n: string) => opts.ways?.[n] ?? [],
    remove: async (n: string) => void images.delete(n),
  };
  return s;
}
const quiet = () => {};

describe("building the images", () => {
  it("there is one for each set of packages, and each version of a problem finds its own", () => {
    expect(plans).toHaveLength(8);
    const names = plans.map((p) => p.name);
    expect(new Set(listChallenges().map((c) => imageName(packagesOf(c))))).toEqual(new Set(names));
    for (const n of names) expect(n).toMatch(/^rehearse-(node|python|java)-[0-9a-f]{16}-[0-9a-f]{8}$/);
  });

  it("a second run builds nothing", async () => {
    const s = service();
    expect((await buildMissing(plans, s, quiet)).sort()).toEqual(plans.map((p) => p.name).sort());
    const lines: string[] = [];
    expect(await buildMissing(plans, s, (l: string) => lines.push(l))).toEqual([]);
    expect(s.built).toHaveLength(8);
    expect(lines).toHaveLength(8);
    for (const l of lines) expect(l).toMatch(/up to date$/);
  });

  it("the first is built alone, the others a few at a time", async () => {
    const s = service();
    await buildMissing(plans, s, quiet);
    expect(s.finishedBefore.slice(0, 2)).toEqual([0, 1]);
    expect(s.most).toBe(4);
  });

  it("an image in which a candidate could become root is removed, and setup fails with the way", async () => {
    const bad = plans[3].name;
    const s = service({ ways: { [bad]: ["su root without a password"] } });
    await expect(buildMissing(plans, s, quiet)).rejects.toThrow(/su root without a password/);
    expect(s.images.has(bad)).toBe(false);
    expect(s.images.size, "the others are kept").toBe(7);
  });

  it("an image that could not be checked is removed as well", async () => {
    const s = service();
    s.waysToRoot = async () => { throw new Error("no answer"); };
    await expect(buildMissing(plans.slice(0, 1), s, quiet)).rejects.toThrow("no answer");
    expect(s.images.size).toBe(0);
  });

  it("a failed build fails setup, and running it again builds only what is missing", async () => {
    const s = service({ fail: plans[5].name });
    await expect(buildMissing(plans, s, quiet)).rejects.toThrow("the build failed");
    expect(s.images.size).toBe(7);
    s.build = async (p) => void s.images.add(p.name);
    expect(await buildMissing(plans, s, quiet)).toEqual([plans[5].name]);
  });
});

describe("what decides an image's name", () => {
  let challenges: any[];
  let sandboxDir: string;
  beforeAll(() => {
    sandboxDir = path.join(tmp, "sandbox");
    fs.cpSync(path.join(ROOT, "sandbox"), sandboxDir, { recursive: true });
    // Copies of three challenges' package files, to change them.
    challenges = ["movie-watchlist", "event-booking", "community-board-spring"].map((id) => {
      const c = listChallenges().find((x) => x.id === id)!;
      const dir = path.join(tmp, id);
      fs.cpSync(path.join(c.dir, "solution"), path.join(dir, "solution"), { recursive: true, filter: (f) => !f.includes("node_modules") });
      return { ...c, dir };
    });
  });
  const names = (): string[] => imagePlans(challenges, sandboxDir).map((p: ImagePlan) => p.name);

  it("a changed package file gives one new image", async () => {
    const s = service();
    const before = names();
    await buildMissing(imagePlans(challenges, sandboxDir), s, quiet);
    fs.appendFileSync(path.join(challenges[1].dir, "solution/requirements.txt"), "\n# changed\n");
    const built = await buildMissing(imagePlans(challenges, sandboxDir), s, quiet);
    expect(built).toHaveLength(1);
    expect(before).not.toContain(built[0]);
    expect(built[0]).toMatch(/^rehearse-python-/);
  });

  it("another changed file of the solution gives none", () => {
    const before = names();
    fs.writeFileSync(path.join(challenges[0].dir, "solution/new-file.js"), "x");
    expect(names()).toEqual(before);
  });

  it.each(["bashrc", "lab-files.mjs", "cloud-profile.sh", "cloud-start.sh", "lab-java-test"])("a changed %s gives all of them a new name", (f) => {
    const before = names();
    fs.appendFileSync(path.join(sandboxDir, f), "\n# changed\n");
    expect(names().filter((n) => before.includes(n))).toEqual([]);
  });
});

describe("what is sent to the cloud service", () => {
  it.each(plans.map((p) => [p.name, p] as const))("%s: only the package files and the lab's tools", async (_name, plan) => {
    const dir = fs.mkdtempSync(path.join(tmp, "context-"));
    prepareContext(plan, dir);
    const files = fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort();
    const packages = { node: ["package-lock.json", "package.json"], python: ["requirements.txt"], java: ["pom.xml"] }[plan.runtime];
    expect(files).toEqual([...["bashrc", "cloud-profile.sh", "cloud-start.sh", "lab-files.mjs", "lab-java-test"], ...packages.map((f) => `packages/${f}`)].sort());
    // The description names files only by their place in that folder.
    const text = await Template.toJSON(describeImage(Template, plan, dir), false);
    expect(text).not.toContain(ROOT);
    expect(text).not.toMatch(/solution|bugs\//);
  });
});

describe("the cloud image and the container are the same", () => {
  const dockerfile = fs.readFileSync(path.join(ROOT, "sandbox/Dockerfile"), "utf8");
  it("from the same base, with the same tools", () => {
    expect(dockerfile).toContain(`\nFROM ${TOOLS.base}\n`);
    expect(/apt-get install -y --no-install-recommends (.*) \\/.exec(dockerfile)![1].split(" ")).toEqual(TOOLS.apt);
    expect(dockerfile).toContain(`FROM maven:${TOOLS.maven.version}-eclipse-temurin-${TOOLS.java.version.split(".")[0]} AS java`);
    expect(TOOLS.java.url).toContain(encodeURIComponent(TOOLS.java.version));
    expect(TOOLS.maven.url).toContain(`apache-maven-${TOOLS.maven.version}-bin`);
  });
  it("with the same environment", () => {
    // Every ENV of the Dockerfile, with the lines joined that end in a backslash.
    const env: Record<string, string> = {};
    for (const [, line] of dockerfile.replaceAll("\\\n", " ").matchAll(/^ENV (.*)$/gm)) {
      for (const [, k, quoted, plain] of line.matchAll(/(\w+)=(?:"([^"]*)"|(\S+))/g)) env[k] = quoted ?? plain;
    }
    const { PATH, ...rest } = CANDIDATE_ENV;
    expect(env).toEqual({ ...rest, PATH: "/opt/venv/bin:$PATH" });
    expect(PATH).toMatch(/^\/opt\/venv\/bin:/);
  });
});

it("without a key, setup says which setting is missing and builds nothing", () => {
  let out = "";
  try {
    execFileSync(process.execPath, ["--import", "tsx", path.join(ROOT, "scripts/setup-hosted.ts")], {
      cwd: ROOT, env: { PATH: process.env.PATH, VITEST: "1" }, stdio: "pipe",
    });
  } catch (e: any) {
    out = String(e.stderr) + String(e.stdout);
  }
  expect(out).toMatch(/E2B_API_KEY is not set/);
  expect(out).not.toMatch(/building/);
});

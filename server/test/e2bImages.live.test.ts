import path from "node:path";
import { Sandbox as Machine } from "e2b";
import { describe, expect, it } from "vitest";
import { listChallenges, loadChallenge, packagesOf } from "../src/challenges.js";
import { ROOT } from "../src/config.js";
import { imageName, ROOT_CHECK } from "../src/sandbox/cloudImage.js";
import { E2BSandbox } from "../src/sandbox/E2BSandbox.js";
import { liveKey } from "./e2bLive.js";

// Uses E2B and its credit. Skipped unless E2B_LIVE_TEST=1: see e2bLive.ts.

const live = describe.runIf(liveKey !== undefined);

live("the images", () => {
  it("nobody can become root in any of them", async () => {
    const { imagePlans, waysToRoot }: any = await import(path.join(ROOT, "scripts/setup-hosted.ts"));
    const names: string[] = imagePlans().map((p: { name: string }) => p.name);
    expect(new Set(names)).toEqual(new Set(listChallenges().map((c) => imageName(packagesOf(c)))));
    const found: Record<string, string[]> = {};
    const todo = [...names];
    await Promise.all([1, 2].map(async () => {
      for (let n = todo.pop(); n; n = todo.pop()) found[n] = await waysToRoot(n, liveKey);
    }));
    expect(found).toEqual(Object.fromEntries(names.map((n) => [n, []])));
  }, 120_000);

  it("the check itself finds a way when there is one", async () => {
    const box = await Machine.create(imageName(packagesOf(loadChallenge("movie-watchlist")!)), { apiKey: liveKey, timeoutMs: 60_000, metadata: { app: "rehearse", kind: "check" } });
    try {
      await box.commands.run("passwd -d root; chmod u+s /usr/bin/su; chmod o+w /usr/local/bin", { user: "root", shell: ["/bin/bash", "-c"] });
      const r = await box.commands.run(ROOT_CHECK, { user: "sandbox", shell: ["/bin/bash", "-c"] });
      expect(r.stdout).toMatch(/su root without a password/);
      expect(r.stdout).toMatch(/runs as somebody else: \/usr\/bin\/su/);
      expect(r.stdout).toMatch(/writable: \/usr\/local\/bin/);
    } finally {
      await box.kill();
    }
  }, 60_000);
});

live("the key", () => {
  it("a wrong one is refused with the setting's name, and is not shown", async () => {
    const wrong = `e2b_${"0".repeat(40)}`;
    const { todo } = await new E2BSandbox({ apiKey: wrong, workspaceDir: () => "", installation: () => "test" }).available();
    expect(todo?.message).toMatch(/E2B refused the key. Correct E2B_API_KEY/);
    expect(JSON.stringify(todo)).not.toContain(wrong);
  });
  it("a right one is accepted, and the images are found", async () => {
    const sandbox = new E2BSandbox({ apiKey: liveKey, workspaceDir: () => "", installation: () => "test" });
    expect(await sandbox.available()).toEqual({ engine: true, image: "current", todo: null });
    expect(await sandbox.depsReady(packagesOf(loadChallenge("movie-watchlist")!))).toBe(true);
    expect(await sandbox.depsReady({ ...packagesOf(loadChallenge("movie-watchlist")!), hash: "0000000000000000" })).toBe(false);
  });
});

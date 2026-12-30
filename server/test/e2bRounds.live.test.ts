import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadBug, loadChallenge } from "../src/challenges.js";
import { inCloud, liveKey, machinesOf, serve } from "./e2bLive.js";
import { dockerReady, testSandbox } from "./helpers.js";

// Uses E2B and its credit. Skipped unless E2B_LIVE_TEST=1: see e2bLive.ts.

const live = describe.runIf(liveKey !== undefined);

live.concurrent("a round at E2B", () => {
  it.each([
    ["Express", "movie-watchlist", "src/live-note.js"],
    ["Django", "event-booking", "live_note.py"],
    ["Spring Boot", "community-board-spring", "src/main/java/LiveNote.java"],
  ])("%s: starts, is scored like a local one, and leaves nothing running", async (_stack, challengeId, newFile) => {
    expect(dockerReady, "the comparison needs Docker").toBe(true);
    const challenge = loadChallenge(challengeId)!;
    const bug = loadBug(challenge, challenge.bugs[0]);
    const cloud = await serve(inCloud, [bug.id]);
    const docker = testSandbox();
    const local = await serve(() => docker, [bug.id]);
    try {
      const [id, localId] = await Promise.all([cloud.start(challengeId), local.start(challengeId)]);
      expect(await machinesOf(id)).toHaveLength(1);
      expect((await cloud.call("GET", `/attempts/${id}`)).body.sandbox).toBe("running");

      // The candidate's own file is there after a save, and one made in the sandbox is shown.
      const saved = await cloud.call("PUT", `/attempts/${id}/file?path=${encodeURIComponent(newFile)}`, { content: "// note\n", baseVersion: null });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect((await cloud.sandbox.exec(id, ["cat", newFile])).output).toBe("// note\n");
      await cloud.sandbox.exec(id, ["sh", "-c", `rm '${newFile}'; echo made > made-there.txt`]);
      const tree = JSON.stringify((await cloud.call("GET", `/attempts/${id}/tree`)).body);
      expect(tree).toContain("made-there.txt");
      expect(tree).not.toContain(path.basename(newFile));

      const [there, here] = await Promise.all([cloud.stream(`/attempts/${id}/test-runs`), local.stream(`/attempts/${localId}/test-runs`)]);
      const results = (r: any) => r.tests.map((t: any) => `${t.name}: ${t.status}`).sort();
      expect(results(there)).toEqual(results(here));
      expect(there.score).toEqual(here.score);
      expect(there.tests.filter((t: any) => t.status === "failed").map((t: any) => t.name).sort()).toEqual([...bug.tests].sort());
      expect(await machinesOf(id), "only the round's own is left").toHaveLength(1);

      await cloud.stream(`/attempts/${id}/finish`);
      expect(await machinesOf(id)).toEqual([]);
    } finally {
      await Promise.all([cloud.close(), local.close()]);
      await docker.cleanupOrphans();
    }
  }, 180_000);
});

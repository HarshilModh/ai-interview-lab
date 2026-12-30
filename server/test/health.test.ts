import { afterEach, describe, expect, it } from "vitest";
import { getHealth } from "../src/health.js";
import { DockerSandbox } from "../src/sandbox/DockerSandbox.js";
import { dockerReady, IMAGE, IMAGE_VERSION } from "./helpers.js";

const opts = { label: "ai-interview-lab-test=health", containerPrefix: "labtest-health-", imageVersion: IMAGE_VERSION };

describe("health", () => {
  const saved = process.env.DOCKER_HOST;
  afterEach(() => {
    if (saved === undefined) delete process.env.DOCKER_HOST;
    else process.env.DOCKER_HOST = saved;
  });

  it("says to start the engine when it is not running", async () => {
    process.env.DOCKER_HOST = "unix:///nonexistent-lab.sock";
    const h = await getHealth(new DockerSandbox({ image: IMAGE, ...opts }));
    expect(h.engine).toBe(false);
    expect(h.ready).toBe(false);
    expect(h.action).toMatch(/Docker is not running/);
  });

  it.skipIf(!dockerReady)("says to run setup when the image is missing", async () => {
    const h = await getHealth(new DockerSandbox({ image: "no-such-image-lab", ...opts }));
    expect(h).toMatchObject({ engine: true, image: "missing", ready: false });
    expect(h.action).toMatch(/npm run setup/);
  });

  it.skipIf(!dockerReady)("reports an image built by an earlier version as outdated", async () => {
    // Same image, but the server now requires a newer version than its label.
    const h = await getHealth(new DockerSandbox({ image: IMAGE, ...opts, imageVersion: IMAGE_VERSION + 1 }));
    expect(h).toMatchObject({ engine: true, image: "outdated", ready: false });
    expect(h.action).toMatch(/earlier version.*npm run setup/);
  });

  it.skipIf(!dockerReady)("detects missing or outdated dependency volumes", async () => {
    const s = new DockerSandbox({ image: IMAGE, ...opts });
    expect(await s.depsReady({ volume: "lab-deps-does-not-exist", target: "/x", runtime: "node", hash: "abc" })).toBe(false);
    expect(await s.depsReady({ volume: "lab-deps-movie-watchlist", target: "/x", runtime: "node", hash: "not-the-current-hash" })).toBe(false);
  });

  it.skipIf(!dockerReady)("is ready after setup", async () => {
    const h = await getHealth(new DockerSandbox({ image: IMAGE, ...opts }));
    expect(h).toMatchObject({ engine: true, image: "current", depsMissing: [], ready: true, action: null });
  });
});

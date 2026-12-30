import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clock } from "../src/clock.js";
import { CloudPlaces } from "../src/sandbox/cloudPlaces.js";
import { CloudRound, MachineGone, type MachineInfo, type MachineService } from "../src/sandbox/cloudRound.js";
import { CloudShell, GONE } from "../src/sandbox/cloudShell.js";
import { SandboxError } from "../src/sandbox/Sandbox.js";
import { Remote } from "./remoteShell.js";

const MIN = 60_000;
const START = Date.parse("2026-01-01T10:00:00Z");
let now: number;
beforeEach(() => {
  now = START;
  vi.spyOn(clock, "now").mockImplementation(() => now);
});
afterEach(() => void vi.restoreAllMocks());
const settle = () => new Promise((r) => setTimeout(r, 30));

/** The cloud service with one machine, which keeps its time limit itself. */
class Cloud implements MachineService<string> {
  calls: string[] = [];
  exists = true;
  from = START;
  until = START + 15 * MIN;
  asleep = false;
  fail: Partial<Record<"connect" | "pause" | "extend" | "look", Error>> = {};
  /** Called when it is paused. */
  onPause = () => {};
  get paused() {
    if (!this.asleep && now >= this.until) this.asleep = true;
    return this.asleep;
  }
  private step(name: "connect" | "pause" | "extend" | "look") {
    if (name !== "look") this.calls.push(name);
    if (this.fail[name]) throw this.fail[name];
    if (name !== "look" && !this.exists) throw new MachineGone();
  }
  connect = async (_: string, ms: number) => {
    this.step("connect");
    if (this.paused) [this.asleep, this.from] = [false, now];
    this.until = now + ms;
    return "machine";
  };
  pause = async () => {
    this.step("pause");
    if (!this.paused) [this.asleep, this.until] = [true, now];
    this.onPause();
  };
  extend = async (_: string, ms: number) => {
    this.step("extend");
    if (this.paused) throw new MachineGone();
    this.until = now + ms;
  };
  remove = async () => {
    this.calls.push("remove");
    this.exists = false;
  };
  look = async (): Promise<MachineInfo | null> => {
    this.step("look");
    return this.exists ? { running: !this.paused, from: this.from, until: this.until } : null;
  };
  answers = async () => this.exists && !this.paused;
  isGone = (e: unknown) => e instanceof MachineGone;
}

function begin(max = 4) {
  const cloud = new Cloud();
  const places = new CloudPlaces(max);
  const ran: [number, number][] = [];
  const log: unknown[] = [];
  let lost = 0;
  const make = (machine: string | null, info: MachineInfo) => new CloudRound<string>({
    id: "m", service: cloud, places, life: { settleMs: 1 },
    takeOver: async () => void cloud.calls.push("take over"),
    ran: (from, to) => void ran.push([(from - START) / MIN, (to - START) / MIN]),
    lost: () => lost++, log: (e) => log.push(e),
  }, info, machine, machine ? places.round() : null);
  const round = make("machine", { running: true, from: START, until: START + 15 * MIN });
  /** Time passes, and the round is looked after as often as in the server. `use`: it is used all the time. */
  const pass = async (minutes: number, use = false) => {
    for (const end = now + minutes * MIN; now < end; ) {
      now += MIN / 4;
      if (use) await round.use(async () => {});
      await round.tend();
    }
  };
  const terminal = async (of = round) => {
    const remote = new Remote();
    /** As E2BSandbox does it. */
    const wake = () => of.use(async () => {}).catch(async (e) => {
      if (!cloud.isGone(e) || (await of.recheck()) !== "gone") throw e;
    });
    const shell = await CloudShell.open(
      Object.assign(remote, { used: () => of.touch(), wake, connect: remote.connect }),
      { cols: 80, rows: 24 }, remote.connect, { delaysMs: [0], giveUpMs: 200 },
    );
    const seen = { text: "", exits: [] as (string | undefined)[] };
    shell.onData((d) => void (seen.text += d.toString().replace(/\x1b\][^\x07]*\x07|\x1b\[\d*m/g, "")));
    shell.onExit((r) => seen.exits.push(r));
    of.shells.add(shell);
    return { remote, shell, seen };
  };
  return { cloud, places, round, ran, log, make, pass, terminal, lost: () => lost };
}

describe("a round that is not used", () => {
  it("is paused after 10 minutes, not before, and is not extended any more", async () => {
    const { cloud, round, pass } = begin();
    await pass(9.75);
    expect(cloud.paused).toBe(false);
    await pass(0.25);
    expect(cloud.paused).toBe(true);
    await pass(120);
    expect(cloud.calls).toEqual(["extend", "pause"]);
    expect(await round.exists(), "asking does not wake it").toBe(true);
    expect(cloud.calls).toHaveLength(2);
  });

  it("goes on with the next use, once for everyone who asks", async () => {
    const { cloud, round, pass } = begin();
    await pass(30);
    expect(await Promise.all([1, 2, 3].map((n) => round.use(async (m) => `${m} ${n}`)))).toEqual(["machine 1", "machine 2", "machine 3"]);
    expect(cloud.calls.filter((c) => c === "connect")).toHaveLength(1);
    await pass(9);
    expect(cloud.paused, "10 minutes from the last use").toBe(false);
  });

  it("is not paused while something long goes on, nor when it is used while pausing begins", async () => {
    const { cloud, round, pass } = begin();
    let end!: () => void;
    const long = round.use(() => new Promise<void>((r) => (end = r)));
    await pass(12);
    expect(cloud.paused).toBe(false);
    end();
    await long;
    now += 11 * MIN;
    const tended = round.tend();
    const used = round.use(async () => cloud.paused);
    await tended;
    expect(await used, "whichever came first, it runs while it is used").toBe(false);
  });

  it("pausing that fails is tried again a minute later, and nothing is lost", async () => {
    const { cloud, round, pass, log } = begin();
    cloud.fail.pause = new Error("offline");
    await pass(10.75);
    expect(cloud.calls.filter((c) => c === "pause")).toHaveLength(1);
    expect(log).toHaveLength(1);
    cloud.fail = {};
    expect(await round.use(async (m) => m)).toBe("machine");
    await pass(10);
    expect(cloud.paused).toBe(true);
  });
});

describe("tidying up", () => {
  it("does not wake a paused machine, and is done before its next use", async () => {
    const { cloud, round, pass } = begin();
    const order: string[] = [];
    await round.tidy(async () => void order.push("at once"));
    expect(order).toEqual(["at once"]);
    await pass(10);
    await round.tidy(async () => void order.push("later"));
    await round.tidy(async () => { throw new Error("no such process"); });
    expect(cloud.paused).toBe(true);
    await round.use(async () => void order.push("use"));
    expect(order).toEqual(["at once", "later", "use"]);
  });
});

describe("a round that is used", () => {
  it("is extended, and paused and continued before the hour ends, again and again", async () => {
    const { cloud, pass, ran } = begin();
    const pauses: number[] = [];
    cloud.onPause = () => pauses.push((now - START) / MIN);
    let longest = 0;
    for (let i = 0; i < 180; i++) {
      await pass(1, true);
      expect(cloud.paused).toBe(false);
      longest = Math.max(longest, now - cloud.from);
    }
    expect(pauses).toEqual([50, 100, 150]);
    expect(longest).toBeLessThanOrEqual(50 * MIN);
    expect(ran.filter(([, to]) => [50, 100, 150].includes(to))).toEqual([[0, 50], [50, 100], [100, 150]]);
  });

  it("waits for a quiet moment, but not beyond 57 minutes", async () => {
    const { cloud, pass, terminal } = begin();
    const { remote, seen } = await terminal();
    remote.command("npm run dev");
    await pass(56.75, true);
    expect(cloud.calls).not.toContain("pause");
    await pass(0.25, true);
    await settle();
    expect(cloud.calls.slice(-2)).toEqual(["pause", "connect"]);
    expect(seen.text).toMatch(/Refreshing the sandbox[^]*The sandbox is back/);
    remote.print("still running\n");
    expect(seen.text).toMatch(/still running\n$/);
  });

  it("a command that ends makes the moment quiet", async () => {
    const { cloud, pass, terminal } = begin();
    const { remote } = await terminal();
    remote.command("npm test");
    await pass(52, true);
    expect(cloud.calls).not.toContain("pause");
    remote.done();
    await pass(0.25, true);
    expect(cloud.calls).toContain("pause");
  });

  it("the time limit is never moved beyond what the service allows", async () => {
    const { cloud, pass, terminal } = begin();
    (await terminal()).remote.command("npm run dev");
    for (let i = 0; i < 56; i++) {
      await pass(1, true);
      expect(cloud.until - START).toBeLessThanOrEqual(59 * MIN);
    }
  });

  it("a refresh that cannot be finished is finished by the next use", async () => {
    const { cloud, round, pass, terminal } = begin();
    const { remote, shell, seen } = await terminal();
    await pass(49.75, true);
    cloud.fail.connect = new Error("offline");
    await pass(0.25);
    expect(seen.text).toMatch(/could not be continued yet\. Press a key/);
    await expect(round.use(async () => {})).rejects.toThrow("offline");
    cloud.fail = {};
    shell.write("ls\r");
    await settle();
    expect(remote.received).toBe("ls\r");
    expect(seen.text).toMatch(/The sandbox continues/);
  });
});

describe("a terminal", () => {
  it("says that it is paused, and a key continues it and arrives once", async () => {
    const { cloud, pass, terminal } = begin();
    const { remote, shell, seen } = await terminal();
    await pass(10);
    expect(remote.open, "no connection is left").toBe(0);
    expect(seen.text.trim()).toBe("[The sandbox is paused, because it was not used. Press a key to continue.]");
    shell.write("l");
    shell.write("s\r");
    await settle();
    expect(cloud.paused).toBe(false);
    expect(remote.received).toBe("ls\r");
    expect(seen.exits).toEqual([]);
    expect(seen.text).not.toMatch(/lost/);
  });

  it("what is typed while the pause begins is not sent into it", async () => {
    const { cloud, pass, terminal } = begin();
    const { remote, shell } = await terminal();
    await pass(9.75);
    cloud.onPause = () => shell.write("late\r");
    await pass(0.25);
    expect(remote.received).toBe("");
    await settle();
    expect(cloud.paused).toBe(false);
    expect(remote.received).toBe("late\r");
  });

  it("typing and output count as use", async () => {
    const { cloud, pass, terminal } = begin();
    const { remote, shell } = await terminal();
    await pass(8);
    shell.write("x");
    await pass(8);
    remote.print("log line\n");
    await pass(8);
    expect(cloud.paused).toBe(false);
    await pass(2);
    expect(cloud.paused).toBe(true);
  });

  it("when there is no place, says why, and does not send later what was typed", async () => {
    const { places, pass, terminal } = begin(2);
    const { remote, shell, seen } = await terminal();
    await pass(10);
    const other = places.round();
    shell.write("rm -r x\r");
    await settle();
    expect(seen.text).toMatch(/All cloud sandboxes for rounds are in use[^]*What was typed is not sent\. Press a key to try again/);
    other();
    shell.write("ls\r");
    await settle();
    expect(remote.received).toBe("ls\r");
  });

  it("markers from around the pause count once", async () => {
    const { pass, terminal } = begin();
    const { remote, shell, seen } = await terminal();
    remote.command("node server.js");
    await pass(10);
    remote.done(1); // written to the file, seen by nobody
    let commands = 0;
    shell.onData((d) => { commands += d.toString().split("\x1b]697;D").length - 1; });
    shell.write("\r");
    await settle();
    expect(commands).toBe(1);
    expect(seen.exits).toEqual([]);
  });

  it("whose paused sandbox was deleted says so", async () => {
    const { cloud, pass, terminal, lost } = begin();
    const { shell, seen } = await terminal();
    await pass(10);
    cloud.exists = false;
    shell.write("x");
    await settle();
    expect(seen.exits).toEqual([GONE]);
    expect(lost()).toBe(1);
  });
});

describe("a machine that changed without this server", () => {
  it("paused by its limit while the server slept: found out, then continued by the next use", async () => {
    const { cloud, round, ran, terminal } = begin();
    const { seen } = await terminal();
    now += 40 * MIN;
    await round.tend();
    expect(ran.at(-1), "only the time it ran").toEqual([0, 15]);
    expect(seen.text).toMatch(/is paused/);
    expect(await round.use(async (m) => m)).toBe("machine");
    expect(cloud.from).toBe(now);
  });

  it("without the look in between, too", async () => {
    const { round, ran } = begin();
    now += 40 * MIN;
    expect(await round.use(async (m) => m)).toBe("machine");
    expect(ran).toEqual([[0, 15]]);
  });

  it("gone: using it says so, its terminal too, and its place is free", async () => {
    const { cloud, round, places, pass, terminal, lost } = begin(2);
    const { seen } = await terminal();
    await pass(10);
    cloud.exists = false;
    await expect(round.use(async () => {})).rejects.toThrow(MachineGone);
    expect(await round.recheck()).toBe("gone");
    expect(await round.exists()).toBe(false);
    expect(seen.exits).toEqual([GONE]);
    expect(lost()).toBe(1);
    places.round();
  });

  it("not known whether it is there: an error, not gone", async () => {
    const { cloud, round, lost } = begin();
    now += 20 * MIN;
    cloud.fail.look = new Error("offline");
    await expect(round.exists()).rejects.toThrow("offline");
    await expect(round.use(async () => {})).rejects.toThrow("offline");
    await round.tend();
    expect(lost()).toBe(0);
  });
});

describe("a machine from before the server was restarted", () => {
  it("is connected to with its first use, and taken over once", async () => {
    const { cloud, make } = begin();
    const old = make(null, { running: true, from: START, until: START + 15 * MIN });
    expect(await old.exists()).toBe(true);
    expect(cloud.calls).toEqual([]);
    await Promise.all([old.use(async () => {}), old.use(async () => {})]);
    expect(cloud.calls).toEqual(["connect", "take over"]);
  });

  it("is paused when nobody comes back", async () => {
    const { cloud, make } = begin();
    const old = make(null, { running: true, from: START, until: START + 15 * MIN });
    now += 10 * MIN;
    await old.tend();
    expect(cloud.calls).toEqual(["pause"]);
  });
});

describe("ending", () => {
  it("removes it, also while it is paused, and counts its time", async () => {
    const { cloud, round, pass, ran, places } = begin(2);
    await pass(3);
    await round.end();
    await round.end();
    expect(cloud.calls).toEqual(["remove"]);
    expect(ran.at(-1)).toEqual([0, 3]);
    await expect(round.use(async () => {})).rejects.toThrow(MachineGone);
    places.round();
    const paused = begin();
    await paused.pass(10);
    const counted = paused.ran.length;
    await paused.round.end();
    expect(paused.cloud.exists).toBe(false);
    expect(paused.ran).toHaveLength(counted);
  });
});

describe("places", () => {
  it("rounds never take the last one", async () => {
    const places = new CloudPlaces(3);
    const first = places.round();
    places.round();
    expect(() => places.round()).toThrow(SandboxError);
    expect(() => places.round()).toThrow(/Try again later/);
    const run = await places.run();
    await expect(places.run()).rejects.toThrow(/All cloud sandboxes are in use/);
    run();
    run(); // twice gives back once
    await places.run();
    first();
    places.round();
    expect(() => places.round()).toThrow();
  });

  it("runs may take those that rounds do not use, and then no round can start", async () => {
    const places = new CloudPlaces(2);
    await places.run();
    await places.run();
    expect(() => places.round()).toThrow(/in use/);
  });

  it("a final run waits its turn, before any other run", async () => {
    const places = new CloudPlaces(2);
    places.round();
    const run = await places.run();
    const order: string[] = [];
    const a = places.run(true).then((free) => (order.push("a"), free));
    const b = places.run(true).then((free) => (order.push("b"), free));
    await settle();
    expect(order).toEqual([]);
    await expect(places.run()).rejects.toThrow();
    run();
    await expect(places.run(), "the place is taken already").rejects.toThrow();
    const free = await a;
    await settle();
    expect(order).toEqual(["a"]);
    free();
    (await b)();
    expect(order).toEqual(["a", "b"]);
    await places.run();
  });

  it("a paused round gives its place away, and needs one to go on", async () => {
    const { places, round, pass } = begin(2);
    expect(() => places.round()).toThrow();
    await pass(10);
    const other = places.round();
    await expect(round.use(async () => {})).rejects.toThrow(/rounds are in use/);
    other();
    await round.use(async () => {});
    expect(() => places.round()).toThrow();
  });

  it("a paused round that is being finished waits, and may have the place that rounds never take", async () => {
    const { places, round, pass } = begin(2);
    await pass(10);
    const other = places.round();
    const run = await places.run();
    let taken = false;
    const finishing = round.use(async () => { taken = true; }, true);
    await settle();
    expect(taken).toBe(false);
    run();
    await finishing;
    expect(taken).toBe(true);
    await round.end();
    await places.run();
    other();
  });

  it("a round that is refreshed keeps its place", async () => {
    const { cloud, places, pass } = begin(2);
    let taken = "";
    cloud.onPause = () => { try { places.round(); taken = "taken"; } catch { taken = "kept"; } };
    await pass(50, true);
    expect(taken).toBe("kept");
  });
});

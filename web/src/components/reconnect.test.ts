import { describe, expect, it } from "vitest";
import { ApiError } from "../api";
import { GIVE_UP_MS, reconnectDelay, whenBack } from "./reconnect";

describe("connecting the terminal again", () => {
  it("happens by itself after a restart (1012) and after a broken connection (1006)", () => {
    for (const code of [1012, 1006, 1001]) expect(reconnectDelay(code, 0, 0)).toBe(1000);
  });

  it("is left to the person when the shell ended or the server refused", () => {
    expect(reconnectDelay(1000, 0, 0)).toBeNull();
    expect(reconnectDelay(4001, 0, 0)).toBeNull();
  });

  it("tries quickly at first and then every 5 seconds, for longer than a restart takes", () => {
    const waits: number[] = [];
    let lost = 0;
    for (;;) {
      const wait = reconnectDelay(1006, waits.length, lost);
      if (wait === null) break;
      waits.push(wait);
      lost += wait;
    }
    expect(waits.slice(0, 5)).toEqual([1000, 2000, 4000, 5000, 5000]);
    expect(Math.max(...waits)).toBe(5000);
    expect(lost).toBeGreaterThan(GIVE_UP_MS);
    expect(GIVE_UP_MS).toBeGreaterThan(2 * 60_000);
  });
});

describe("asking until the service is back", () => {
  const noWait = async () => {};

  it("goes on while there is no answer or it is not ready, and gives the answer", async () => {
    const answers = [0, 502, 503, 504];
    expect(await whenBack(async () => {
      if (answers.length) throw new ApiError(answers.shift()!, "not now");
      return "the round";
    }, noWait)).toBe("the round");
  });

  it("stops at once when it is refused, and at some point when nothing comes back", async () => {
    let asked = 0;
    const failing = (status: number) => whenBack(async () => { asked++; throw new ApiError(status, "no"); }, noWait);
    await expect(failing(404)).rejects.toThrow("no");
    expect(asked).toBe(1);
    await expect(failing(0)).rejects.toThrow("no");
    expect(asked).toBeLessThan(100);
  });
});

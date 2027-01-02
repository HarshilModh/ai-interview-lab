import { describe, expect, it } from "vitest";
import { takeTour } from "./firstTours";

const storage = (start?: string) => {
  const kept = new Map<string, string>(start ? [["rehearse.tour", start]] : []);
  return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
};

describe("the tours that open by themselves", () => {
  it("opens each once, the challenge page first", () => {
    const s = storage();
    expect([takeTour("challenges", s), takeTour("challenges", s)]).toEqual([true, false]);
    expect([takeTour("workspace", s), takeTour("workspace", s)]).toEqual([true, false]);
    expect(takeTour("challenges", s)).toBe(false);
  });

  it("does not open the one of the workspace for somebody who did not get the first", () => {
    const s = storage();
    expect(takeTour("workspace", s)).toBe(false);
    expect(takeTour("challenges", s)).toBe(true);
  });

  it("opens none when the browser cannot remember it", () => {
    const blocked = { getItem: () => null, setItem: () => { throw new Error("blocked"); } };
    expect(takeTour("challenges", blocked)).toBe(false);
    expect(takeTour("challenges")).toBe(false); // no storage at all, as in this test
  });
});

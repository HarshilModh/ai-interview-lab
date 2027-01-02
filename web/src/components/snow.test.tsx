import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SnowToggle } from "./Snow";
import { firstSnow, makeFlakes, moveFlake, SNOWS_UNTIL } from "./snowModel";

describe("snow", () => {
  it("spreads flakes over the window, with a limit for large ones and none for an empty one", () => {
    const flakes = makeFlakes(600, 400);
    expect(flakes).toHaveLength(60);
    expect(flakes.every((f) => f.x >= 0 && f.x <= 600 && f.y >= 0 && f.y <= 400)).toBe(true);
    expect(makeFlakes(5000, 5000)).toHaveLength(320);
    expect(makeFlakes(0, 0)).toEqual([]);
  });

  it("falls, and comes back at the top after leaving the bottom", () => {
    const f = { x: 50, y: 10, r: 1, speed: 20, phase: 0, alpha: 1 };
    moveFlake(f, 0.5, 100, 100);
    expect(f.y).toBe(20);
    f.y = 101;
    moveFlake(f, 0.5, 100, 100, () => 0.25);
    expect(f).toMatchObject({ x: 25, y: -1 });
  });

  it("tells screen readers whether it is on", () => {
    const html = (on: boolean) => renderToStaticMarkup(createElement(SnowToggle, { snow: { on, note: false, toggle: () => {}, noteDone: () => {} } }));
    expect(html(true)).toContain('aria-pressed="true"');
    expect(html(false)).toContain('aria-pressed="false"');
  });

  it("is on by default until the end date, and says once where to turn it off", () => {
    expect(firstSnow(null, false, SNOWS_UNTIL - 1, false)).toEqual({ on: true, note: true });
    expect(firstSnow(null, true, SNOWS_UNTIL - 1, false)).toEqual({ on: true, note: false });
    expect(firstSnow(null, false, SNOWS_UNTIL, false)).toEqual({ on: false, note: false });
  });

  it("keeps the person's own choice, before and after the end date, without the note", () => {
    for (const now of [SNOWS_UNTIL - 1, SNOWS_UNTIL]) {
      expect(firstSnow("off", false, now, false)).toEqual({ on: false, note: false });
      expect(firstSnow("on", false, now, true)).toEqual({ on: true, note: false });
    }
  });

  it("does not start by itself for somebody who asks for less motion", () => {
    expect(firstSnow(null, false, SNOWS_UNTIL - 1, true)).toEqual({ on: false, note: false });
  });
});

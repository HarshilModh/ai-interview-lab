import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SnowToggle } from "./Snow";
import { makeFlakes, moveFlake } from "./snowModel";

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
    const html = (on: boolean) => renderToStaticMarkup(createElement(SnowToggle, { on, onToggle: () => {} }));
    expect(html(true)).toContain('aria-pressed="true"');
    expect(html(false)).toContain('aria-pressed="false"');
  });
});

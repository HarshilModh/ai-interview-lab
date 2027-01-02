import fs from "node:fs";
import path from "node:path";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TemplateInfo } from "../api";
import { tourSteps } from "./PickerTour";
import { placeCard, scrollFor } from "./Tour";

/** The tour of the challenge page. */

const DIR = path.resolve(__dirname, "../../../templates");
const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")));
const templates = files as unknown as TemplateInfo[];

const words = (counted: boolean, list = templates) =>
  renderToStaticMarkup(createElement(Fragment, null, ...tourSteps(list, counted).map((s) => createElement("div", { key: s.at }, s.title, " ", s.body))))
    .replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("what the tour says", () => {
  it("points only at parts that the page has", () => {
    const page = fs.readFileSync(path.join(__dirname, "ChallengePicker.tsx"), "utf8");
    for (const s of tourSteps(templates, true)) expect(page).toMatch(new RegExp(`data-tour=("${s.at}"|\\{i === 0 \\? "${s.at}")`));
  });

  it("says what each shipped round is good for, beyond its summary", () => {
    expect(templates).toHaveLength(5);
    for (const t of templates) {
      expect(words(true)).toContain(t.name);
      expect(words(true), t.id).not.toContain(t.summary);
    }
  });

  it("shows the summary of a round it does not know", () => {
    expect(words(true, [{ ...templates[0], id: "mine", name: "Mine", summary: "My own rules." }])).toContain("Mine My own rules.");
  });

  it("speaks of counted rounds only where they are counted", () => {
    expect(words(true)).toContain("counts for today");
    expect(words(false)).not.toContain("counts for today");
  });

  it("never says how often the assistant is wrong", () => {
    for (const t of files.filter((f) => f.assistant.fallibleRate > 0)) {
      expect(words(true)).not.toMatch(new RegExp(`${t.assistant.fallibleRate}|${t.assistant.fallibleRate * 100} ?%|\\b${t.assistant.maxPlantedFlaws}\\b`));
    }
  });
});

describe("where the card goes", () => {
  const view = { width: 1280, height: 800 };
  const card = { width: 350, height: 300 };
  it("goes beside the part, on the side that has room", () => {
    expect(placeCard({ left: 100, top: 200, width: 600, height: 120 }, card, view)).toEqual({ left: 716, top: 200 });
    expect(placeCard({ left: 770, top: 100, width: 400, height: 400 }, card, view)).toEqual({ left: 404, top: 100 });
  });
  it("goes under or above a wide part, and to the corner when there is no room", () => {
    expect(placeCard({ left: 50, top: 100, width: 1180, height: 100 }, card, view)).toEqual({ left: 50, top: 216 });
    expect(placeCard({ left: 50, top: 600, width: 1180, height: 150 }, card, view)).toEqual({ left: 50, top: 284 });
    expect(placeCard({ left: 50, top: 20, width: 1180, height: 760 }, card, view)).toEqual({ left: 918, top: 488 });
  });
  it("stays inside the window", () => {
    expect(placeCard({ left: 100, top: 700, width: 600, height: 60 }, card, view).top).toBe(488);
    expect(placeCard({ left: 100, top: -80, width: 600, height: 60 }, card, view).top).toBe(12);
  });
  it("is at the bottom of a small screen, with the part at the top", () => {
    const phone = { width: 375, height: 800 };
    expect(placeCard({ left: 16, top: 400, width: 343, height: 200 }, card, phone)).toEqual({ left: 12, top: 488 });
    expect(scrollFor({ left: 16, top: 400, width: 343, height: 200 }, phone)).toBe(384);
  });
  it("brings the part to the middle of a large screen, or its top when it is too high", () => {
    expect(scrollFor({ left: 0, top: 900, width: 400, height: 200 }, view)).toBe(600);
    expect(scrollFor({ left: 0, top: 900, width: 400, height: 900 }, view)).toBe(884);
  });
});

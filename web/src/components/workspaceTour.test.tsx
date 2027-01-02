import fs from "node:fs";
import path from "node:path";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Attempt } from "../api";
import { workspaceSteps } from "./workspaceTour";

/** The tour of the workspace. */

const round = (over: object = {}) => ({ stages: null, secondsLeft: 3000, assistant: { enabled: true }, ...over }) as unknown as Attempt;
const words = (a: Attempt) =>
  renderToStaticMarkup(createElement(Fragment, null, ...workspaceSteps(a).map((s) => createElement("div", { key: s.at }, s.title, " ", s.body))))
    .replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("the tour of the workspace", () => {
  it("points only at parts that the workspace has", () => {
    const code = ["TopBar", "TaskPanel", "FileTree", "EditorTabs", "BottomPanel"].map((f) => fs.readFileSync(path.join(__dirname, `${f}.tsx`), "utf8")).join("");
    for (const s of workspaceSteps(round())) expect(code.split(`data-tour="${s.at}"`), s.at).toHaveLength(2);
  });

  it("speaks of the assistant only where there is one", () => {
    expect(words(round())).toContain("Assistant");
    expect(words(round({ assistant: { enabled: false } }))).not.toMatch(/assistant/i);
  });

  it("warns that the clock keeps running only where there is one", () => {
    expect(words(round())).toContain("The clock keeps running");
    expect(words(round({ secondsLeft: null }))).not.toContain("The clock keeps running");
  });

  it("does not speak of bugs or tickets in a staged round", () => {
    expect(words(round())).toMatch(/ticket/);
    expect(words(round({ stages: { total: 3, unlocked: [] } }))).not.toMatch(/\bbugs?\b|\btickets?\b|\bfix(es)?\b/i);
  });
});

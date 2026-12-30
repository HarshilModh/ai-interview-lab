import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Report as ReportData, ReportLinks } from "../api";
import { Report } from "./Report";

/** Task 4.3: "Show in replay" appears only where the report has a link. */

const report = (links?: ReportLinks): ReportData => ({
  rulesVersion: 3, generatedAt: "2026-01-01T00:00:00.000Z", attemptId: "abc12", challenge: { id: "c", title: "C" },
  outcome: "finished", finalScore: { passed: 1, total: 2, regressions: [] }, finalRun: null, band: "borderline", bandRule: "r",
  areas: [
    { key: "reproduce", label: "Reproduce before fixing", score: 4, rule: "4", evidence: "e" },
    { key: "prompts", label: "Prompt quality", score: null, rule: "Not scored", evidence: "", reason: "no assistant" },
    { key: "discipline", label: "Testing discipline", score: 2, rule: "2", evidence: "e" },
  ],
  tickets: [
    { id: "T1", ticket: "a", status: "fixed", file: "f", category: "k", fix: "x", explanation: null },
    { id: "T2", ticket: "b", status: "missed", file: "f", category: "k", fix: "x", explanation: null },
  ],
  suggestions: [{ area: "discipline", text: "Run the tests." }],
  explanations: { status: "none", answered: 0 },
  notes: [],
  links,
});

const html = (r: ReportData) => renderToStaticMarkup(createElement(Report, { report: r, onFiles: () => {}, onBack: () => {} }));
const linked = (markup: string) => [...markup.matchAll(/href="#\/attempt\/abc12\/replay\/(\d+)" aria-label="Show ([^"]+) in the replay"/g)].map((m) => [m[2], Number(m[1])]);

describe("the report's heading", () => {
  it("names the stack, and nothing extra for a report saved without one", () => {
    const words = (r: ReportData) => html(r).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(words({ ...report(), challenge: { id: "c", title: "C", stack: "Django" } })).toContain("Django · Finished attempt");
    expect(words(report())).toMatch(/C Finished attempt/);
  });
});

describe("report links into the replay", () => {
  it("links each area, ticket and suggestion that has an event, to the first one", () => {
    const markup = html(report({ areas: { reproduce: [2, 9], discipline: [7] }, suggestions: [[7]], tickets: { T1: 5, T2: null } }));
    expect(linked(markup)).toEqual([
      ["Reproduce before fixing", 2],
      ["Testing discipline", 7],
      ["ticket T1", 5],
      ["suggestion 1", 7],
    ]);
  });

  it("renders no link where the report has none", () => {
    expect(linked(html(report({ areas: {}, suggestions: [[]], tickets: {} })))).toEqual([]);
    expect(linked(html(report()))).toEqual([]);
  });

  it("offers the replay in the header", () => {
    expect(html(report())).toContain(">Replay</button>");
  });
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Narrative, NarrativeState, Report } from "../api";
import { AreaNote, Explanation, NarrativeSection } from "./Narrative";
import { citationPieces, explanationSummary, missingCitations } from "./narrativeModel";

/** Task 6.1: how citations are drawn, and when the narrative can be written. */

const overview = { text: "You ran the tests first [#3][#999].", citations: [{ seq: 3, found: true }, { seq: 999, found: false }] };
const narrative: Narrative = {
  provider: "gemini", modelId: "gemini-x", generatedAt: "2026-01-01T00:00:00.000Z", usage: { inputTokens: 1, outputTokens: 1 },
  overview,
  areas: [{ key: "reproduce", text: "Again [#999] and [#7].", citations: [{ seq: 999, found: false }, { seq: 7, found: true }] }],
};
const writer = { available: true as const, provider: "claude", modelId: "claude-x" };

const section = (state: NarrativeState | null, over: { writing?: boolean; error?: string } = {}) =>
  renderToStaticMarkup(
    createElement(NarrativeSection, { attemptId: "abc12", state, writing: over.writing ?? false, error: over.error ?? null, onWrite: () => {} }),
  );
const button = (markup: string) => /<button[^>]*>[^<]*<\/button>/.exec(markup)?.[0] ?? "";

describe("citations", () => {
  it("splits a paragraph into text and citations", () => {
    expect(citationPieces(overview)).toEqual([
      { text: "You ran the tests first " }, { seq: 3, found: true }, { seq: 999, found: false }, { text: "." },
    ]);
  });

  it("links an event in the log to the replay and shows a missing one as text", () => {
    const markup = section({ narrative, writer });
    expect(markup).toContain('<a class="cite" href="#/attempt/abc12/replay/3" aria-label="Show event 3 in the replay">#3</a>');
    expect(markup).toContain(">[#999]</span>");
    expect(markup).not.toContain("replay/999");
  });

  it("puts a space between citations written one after another", () => {
    expect(section({ narrative, writer })).toContain('#3</a> <span class="cite-missing"');
  });

  it("counts each missing event once", () => {
    expect(missingCitations(narrative)).toBe(1);
    expect(section({ narrative, writer })).toContain("1 event it cites is not in the log.");
  });

  it("says when an area has no paragraph", () => {
    expect(renderToStaticMarkup(createElement(AreaNote, { attemptId: "abc12", paragraph: null }))).toContain("No paragraph written.");
  });
});

describe("judged explanations", () => {
  const given = (...texts: (string | null)[]) => ({ tickets: texts.map((explanation, i) => ({ id: `T${i + 1}`, explanation })) }) as unknown as Report;
  const judgedAs = (...verdicts: ("right" | "partly" | "wrong")[]): Narrative => ({ ...narrative, explanations: verdicts.map((verdict, i) => ({ id: `T${i + 1}`, verdict, text: "t" })) });

  it("sums them up in the scorecard, or says why there is nothing", () => {
    expect(explanationSummary(given(null), judgedAs())).toBe("You gave no explanations.");
    expect(explanationSummary(given("a"), null)).toContain("Not judged yet");
    expect(explanationSummary(given("a"), narrative)).toContain("Rewrite it to have them judged");
    expect(explanationSummary(given("a", "b", "c", "d", null), judgedAs("right", "partly", "wrong"))).toBe(
      "1 of 4 right, 1 partly right, 1 not right, 1 not judged. The model's judgement, not part of the band.",
    );
    const staged = { tickets: [], stages: [{ number: 1, status: "passed", explanation: "a" }, { number: 2, status: "not reached" }] } as unknown as Report;
    expect(explanationSummary(staged, judgedAs("right"))).toMatch(/^1 of 1 right\. /);
  });

  it("shows the verdict in words beside the explanation, and nothing before it is judged", () => {
    const show = (judgement?: NonNullable<Narrative["explanations"]>[number]) => renderToStaticMarkup(createElement(Explanation, { text: "Mine.", judgement }));
    expect(show()).toBe("<dt>Your explanation</dt><dd>Mine.</dd>");
    expect(show({ id: "T1", verdict: "wrong", text: "Another <cause>." })).toMatch(/The model&#x27;s view.*>Not right<\/span> Another &lt;cause&gt;\./);
  });
});

describe("writing the narrative", () => {
  it("offers to write, naming who writes and what is sent", () => {
    const markup = section({ narrative: null, writer });
    expect(button(markup)).toContain(">Write the narrative<");
    expect(button(markup)).not.toContain("disabled");
    expect(markup).toContain("Claude (claude-x) writes it with your key.");
  });

  it("is disabled with the reason when no provider is usable, keeping a saved narrative", () => {
    const none = { available: false as const, reason: "No key is saved." };
    const fresh = section({ narrative: null, writer: none });
    expect(button(fresh)).toContain("disabled");
    expect(fresh).toContain("It cannot be written now: No key is saved.");
    const saved = section({ narrative, writer: none });
    expect(button(saved)).toContain("disabled");
    expect(saved).toContain("You ran the tests first");
  });

  it("names the writer of a saved narrative and says the scores come from rules", () => {
    const markup = section({ narrative, writer });
    expect(markup).toContain("Written by Gemini (<code>gemini-x</code>)");
    expect(markup).toContain("the scores come from fixed rules");
    expect(button(markup)).toContain(">Rewrite<");
  });

  it("shows progress, and an error with the saved narrative still there", () => {
    expect(button(section({ narrative: null, writer }, { writing: true }))).toContain("disabled");
    const failed = section({ narrative, writer }, { error: "The AI provider returned an error. Try again." });
    expect(failed).toContain("The AI provider returned an error. Try again. The narrative above is the one saved before.");
    expect(failed).toContain("You ran the tests first");
  });
});

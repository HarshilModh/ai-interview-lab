import { describe, expect, it } from "vitest";
import type { TemplateInfo } from "../api";
import { countdownState, defaultTemplate, fitsChallenge, formatCountdown, initials, misfit, scoreWords, secondsLeftAt, stackKind, stageNews, templateRules, templateSpecs } from "./rounds";

const tpl = (over: Partial<TemplateInfo> = {}, a: Partial<TemplateInfo["assistant"]> = {}): TemplateInfo => ({
  id: "t", name: "T", summary: "", mode: "bugfix", timeLimitMin: 60,
  assistant: { enabled: true, locked: true, context: "current-file", messageBudget: 15, tier: "weak", style: "guide", ...a },
  mayBeWrong: false, mayBeWrongText: "", available: true, unavailableReason: null, ...over,
});

describe("countdown", () => {
  it("formats minutes and seconds, and hours past an hour", () => {
    expect(formatCountdown(3600)).toBe("1:00:00");
    expect(formatCountdown(2405)).toBe("40:05");
    expect(formatCountdown(59)).toBe("0:59");
    expect(formatCountdown(-3)).toBe("0:00");
  });

  it("warns in the last 5 minutes and is up at zero", () => {
    expect(countdownState(301)).toBe("normal");
    expect(countdownState(300)).toBe("warn");
    expect(countdownState(1)).toBe("warn");
    expect(countdownState(0)).toBe("up");
  });

  it("counts down from the server's value and the time it arrived", () => {
    expect(secondsLeftAt(600, 1_000, 1_000)).toBe(600);
    expect(secondsLeftAt(600, 1_000, 11_500)).toBe(590);
    expect(secondsLeftAt(5, 0, 60_000)).toBe(0);
  });
});

describe("template rules in plain words", () => {
  it("describes a locked template's time, context, budget, model and style", () => {
    expect(templateRules(tpl())).toEqual([
      "60 minutes, then it finishes by itself", "Assistant sees only the open file", "15 messages", "Weak model", "Gives hints; never writes the fix",
    ]);
    expect(templateRules(tpl({}, { context: "full-repo", messageBudget: null, tier: "strong", style: "proposes" }))).toEqual([
      "60 minutes, then it finishes by itself", "Assistant can read the whole repository", "No message limit", "Strong model", "Proposes changes as short code snippets",
    ]);
  });

  it("describes free practice and uses the configured budget for a default", () => {
    expect(templateRules(tpl({ timeLimitMin: null }, { locked: false, enabled: false }))).toEqual([
      "No time limit", "You choose whether to have an assistant, and its settings",
    ]);
    expect(templateRules(tpl({}, { messageBudget: "default" }), 20)[2]).toBe("20 messages");
  });

  it("never mentions a rate or a number of flaws", () => {
    const text = templateRules(tpl({ mayBeWrong: true }, { style: "proposes" })).join(" ");
    expect(text).not.toMatch(/%|rate|flaw|wrong/i);
  });

  it("starts on the first available template and matches modes", () => {
    const list = [tpl({ id: "a", available: false }), tpl({ id: "b" }), tpl({ id: "c" })];
    expect(defaultTemplate(list)?.id).toBe("b");
    expect(fitsChallenge(tpl({ mode: "any" }), "bugfix")).toBe(true);
    expect(fitsChallenge(tpl({ mode: "staged" }), "bugfix")).toBe(false);
  });
});

describe("template rules at a glance", () => {
  it("cuts each rule to a few words, with numbers apart", () => {
    expect(templateSpecs(tpl())).toEqual([
      { kind: "time", num: "60", text: "min" }, { kind: "context", text: "Open file" },
      { kind: "budget", num: "15", text: "messages" }, { kind: "tier", text: "Weak model" },
    ]);
    expect(templateSpecs(tpl({}, { context: "full-repo", messageBudget: null, tier: "strong" })).map((s) => s.text)).toEqual(["min", "Whole repo", "No limit", "Strong model"]);
  });

  it("covers free practice, no assistant and the configured budget", () => {
    expect(templateSpecs(tpl({ timeLimitMin: null }, { locked: false, enabled: false }))).toEqual([{ kind: "time", text: "No timer" }, { kind: "choose", text: "You set the assistant" }]);
    expect(templateSpecs(tpl({}, { enabled: false }))[1]).toEqual({ kind: "assistant", text: "No assistant" });
    expect(templateSpecs(tpl({}, { messageBudget: "default" }), 20)[2]).toEqual({ kind: "budget", num: "20", text: "messages" });
  });

  it("never mentions a rate or a number of flaws", () => {
    const text = templateSpecs(tpl({ mayBeWrong: true }, { style: "proposes" })).map((s) => s.text).join(" ");
    expect(text).not.toMatch(/%|rate|flaw|wrong/i);
  });
});

describe("staged rounds", () => {
  it("says why a round does not fit, and what does", () => {
    const open = tpl();
    expect(misfit(open, "staged")).toBe("This round does not fit. Pick a staged round or free practice.");
    expect(misfit(tpl({ mode: "staged" }), "bugfix")).toBe("This round does not fit. Pick a bug-fix round or free practice.");
    expect(misfit(open, "bugfix")).toBeNull();
    for (const mode of ["bugfix", "staged"]) expect(misfit(tpl({ mode: "any" }), mode)).toBeNull();
  });

  it("the guide's limit is worded for the round", () => {
    expect(templateRules(tpl({ mode: "staged" })).at(-1)).toBe("Gives hints; never writes the solution");
    expect(templateRules(tpl()).at(-1)).toBe("Gives hints; never writes the fix");
  });

  const stages = (unlocked: number, passed: number) => ({
    total: 3, unlocked: Array.from({ length: unlocked }, (_, i) => ({ number: i + 1, title: "t", task: "", passed: i < passed })),
  });
  const score = (passed: number) => ({ passed, total: 3, regressions: [] });

  it("counts stages from the first moment, before any run", () => {
    expect(scoreWords({ score: null, stages: stages(1, 0), bugCount: 0 })).toEqual({ passed: null, total: 3, unit: "stages", spoken: "not scored yet" });
    expect(scoreWords({ score: score(2), stages: stages(3, 2), bugCount: 0 }).spoken).toBe("2 of 3 stages passed");
    expect(scoreWords({ score: null, stages: null, bugCount: 6 })).toEqual({ passed: null, total: 6, unit: "", spoken: "not scored yet" });
  });

  it("announces an unlock, the last pass once, and nothing else", () => {
    const at2 = { stages: stages(2, 1), score: score(1) };
    expect(stageNews({ score: score(2), unlocked: { number: 3, title: "Doors" } }, at2)).toEqual({
      stage: 3, text: "Stage 2 passed. Stage 3 is unlocked: Doors. Its tests are in the file tree.",
    });
    expect(stageNews({ score: score(1), unlocked: null }, at2)).toBeNull();
    expect(stageNews({ score: null, unlocked: null }, at2)).toBeNull();
    const at3 = { stages: stages(3, 2), score: score(2) };
    expect(stageNews({ score: score(3), unlocked: null }, at3)).toMatchObject({ stage: null, text: expect.stringContaining("All 3 stages passed") });
    expect(stageNews({ score: score(3), unlocked: null }, { ...at3, score: score(3) })).toBeNull();
    expect(stageNews({ score: score(6), unlocked: null }, { stages: null, score: null })).toBeNull();
  });
});

describe("challenge marks", () => {
  it("takes two initials and a hue per stack item", () => {
    expect(initials("Community Board")).toBe("CB");
    expect(initials("Movie Watchlist & Recommendations")).toBe("MW");
    expect(initials("loans")).toBe("LO");
    expect(["Express", "TypeScript", "Jest (SQLite)", "Rust"].map(stackKind)).toEqual(["js", "ts", "test", "other"]);
  });
});

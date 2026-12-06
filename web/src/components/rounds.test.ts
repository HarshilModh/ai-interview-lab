import { describe, expect, it } from "vitest";
import type { TemplateInfo } from "../api";
import { countdownState, defaultTemplate, fitsChallenge, formatCountdown, secondsLeftAt, templateRules } from "./rounds";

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

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { config } from "../src/config.js";
import { loadTemplates, mayBeWrongText, parseTemplate, TemplateError, toPublicTemplate } from "../src/templates.js";

/** A valid untrusted-style template; each case below breaks one thing. */
const valid = () => ({
  id: "t1",
  name: "Test round",
  summary: "A round for tests.",
  mode: "bugfix",
  timeLimitMin: 30,
  assistant: {
    enabled: true, locked: true, context: "full-repo", messageBudget: 20, modelTier: "strong",
    style: "proposes", fallibleRate: 0.3, maxPlantedFlaws: 3,
  },
});

const reject = (raw: unknown, file = "t1.json") => {
  try {
    parseTemplate(raw, file);
  } catch (e) {
    expect(e).toBeInstanceOf(TemplateError);
    return (e as Error).message;
  }
  throw new Error("the template was accepted");
};

/** A folder holding the given files (name -> object or raw text). */
function folder(files: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lab-templates-"));
  for (const [name, body] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), typeof body === "string" ? body : JSON.stringify(body));
  }
  return dir;
}

describe("template files (1.2)", () => {
  it("accepts a valid file", () => {
    const t = parseTemplate(valid(), "t1.json");
    expect(t.assistant.fallibleRate).toBe(0.3);
    expect(t.timeLimitMin).toBe(30);
  });

  it("rejects an unknown field, naming it", () => {
    expect(reject({ ...valid(), bugCount: 3 })).toMatch(/t1\.json.*bugCount|Unrecognized key.*bugCount/);
    expect(reject({ ...valid(), assistant: { ...valid().assistant, explainStep: true } })).toMatch(/t1\.json/);
  });

  it("rejects a budget of 0 or above the maximum", () => {
    expect(reject({ ...valid(), assistant: { ...valid().assistant, messageBudget: 0 } })).toMatch(/assistant\.messageBudget/);
    expect(reject({ ...valid(), assistant: { ...valid().assistant, messageBudget: 201 } })).toMatch(/assistant\.messageBudget/);
  });

  it("rejects a fallible rate with an unlocked assistant, the guide style or no cap", () => {
    expect(reject({ ...valid(), assistant: { ...valid().assistant, locked: false } })).toMatch(/fallibleRate: needs locked/);
    expect(reject({ ...valid(), assistant: { ...valid().assistant, style: "guide" } })).toMatch(/fallibleRate: needs style/);
    const { maxPlantedFlaws: _cap, ...noCap } = valid().assistant;
    expect(reject({ ...valid(), assistant: noCap })).toMatch(/maxPlantedFlaws/);
  });

  it("rejects a rate outside 0 to 1", () => {
    expect(reject({ ...valid(), assistant: { ...valid().assistant, fallibleRate: 1.5 } })).toMatch(/fallibleRate/);
    expect(reject({ ...valid(), assistant: { ...valid().assistant, fallibleRate: -0.1 } })).toMatch(/fallibleRate/);
  });

  it("rejects a locked template missing a required field", () => {
    const { modelTier: _tier, ...noTier } = valid().assistant;
    expect(reject({ ...valid(), assistant: noTier })).toMatch(/assistant\.modelTier: is required/);
  });

  it("rejects an id that differs from the file name", () => {
    expect(reject(valid(), "other.json")).toMatch(/must equal the file name "other"/);
  });

  it("rejects two files with the same id, and bad JSON, naming the file", () => {
    const dup = folder({ "a.json": { ...valid(), id: "a" }, "b.json": { ...valid(), id: "a" } });
    expect(() => loadTemplates(dup)).toThrow(/b\.json is invalid: id "a" must equal the file name "b"/);
    const bad = folder({ "t1.json": "{ not json" });
    expect(() => loadTemplates(bad)).toThrow(/t1\.json is not valid JSON/);
  });

  it("gives the browser the rules and whether the assistant may be wrong, never the rate, cap or seed", () => {
    const pub = toPublicTemplate(parseTemplate(valid(), "t1.json"));
    expect(pub.mayBeWrong).toBe(true);
    expect(pub.mayBeWrongText).toBe(mayBeWrongText(true));
    const json = JSON.stringify(pub);
    expect(json).not.toMatch(/fallibleRate|maxPlanted|\b0\.3\b|seed/);
    expect(pub.assistant).toEqual({ enabled: true, locked: true, context: "full-repo", messageBudget: 20, tier: "strong", style: "proposes" });
  });
});

describe("the five shipped templates (1.3)", () => {
  const shipped = loadTemplates(config.templatesDir);
  const byId = Object.fromEntries(shipped.map((t) => [t.id, t]));

  it("are the five of design decision 3", () => {
    expect(Object.keys(byId).sort()).toEqual([
      "bugfix-limited-assistant", "bugfix-open-assistant", "bugfix-untrusted-assistant", "free-practice", "staged-build",
    ]);
    const shape = (id: string) => {
      const t = byId[id];
      return [t.mode, t.timeLimitMin, t.assistant.enabled, t.assistant.locked, t.assistant.context, t.assistant.messageBudget, t.assistant.modelTier, t.assistant.style];
    };
    expect(shape("bugfix-open-assistant")).toEqual(["bugfix", 60, true, true, "full-repo", null, "strong", "guide"]);
    expect(shape("bugfix-limited-assistant")).toEqual(["bugfix", 60, true, true, "current-file", 15, "weak", "guide"]);
    expect(shape("bugfix-untrusted-assistant")).toEqual(["bugfix", 60, true, true, "full-repo", 20, "strong", "proposes"]);
    expect(shape("staged-build")).toEqual(["staged", 45, true, true, "full-repo", 20, "strong", "guide"]);
    expect(shape("free-practice")).toEqual(["any", null, false, false, "full-repo", undefined, undefined, "guide"]);
  });

  it("only the untrusted one has a fallible rate", () => {
    const fallible = shipped.filter((t) => t.assistant.fallibleRate > 0).map((t) => [t.id, t.assistant.fallibleRate, t.assistant.maxPlantedFlaws]);
    expect(fallible).toEqual([["bugfix-untrusted-assistant", 0.3, 3]]);
  });

  it("name no company in any text", () => {
    const text = JSON.stringify(shipped).toLowerCase();
    for (const word of ["google", "anthropic", "openai", "gemini", "claude", "meta", "amazon", "microsoft"]) expect(text).not.toContain(word);
  });
});

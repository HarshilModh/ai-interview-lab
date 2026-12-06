import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ASSISTANT_LIMITS, config } from "./config.js";

/**
 * ROUND TEMPLATES.
 *
 * A round format is one JSON file in `templates/` (or $TEMPLATES_DIR). It fixes the time
 * limit and the assistant: on or off, context mode, budget, model tier, whether the
 * candidate may change those, the assistant's style and, for the untrusted round, how
 * often the assistant plants a flaw. Every file is checked when the server starts; one
 * bad file stops the server with the file name and the field, never skipped silently.
 *
 * The browser sees `toPublicTemplate()`: the rules in words and whether the assistant may
 * be wrong, never the fallible rate or the cap.
 */

const assistantSchema = z
  .object({
    enabled: z.boolean(),
    /** true: the candidate cannot change context, budget, tier or on/off. */
    locked: z.boolean(),
    context: z.enum(["full-repo", "current-file"]).optional(),
    /** A whole number of messages, or null for no limit. Absent: the configured default. */
    messageBudget: z.number().int().min(1).max(ASSISTANT_LIMITS.maxMessageBudget).nullable().optional(),
    modelTier: z.enum(["strong", "weak"]).optional(),
    /** guide: never writes the fix. proposes: may show a proposed change as a short code block. */
    style: z.enum(["guide", "proposes"]).default("guide"),
    /** Chance per prompt that the reply is asked to contain one planted flaw. */
    fallibleRate: z.number().min(0).max(1).default(0),
    /** The most flaws planted in one attempt. Needed when the rate is above 0. */
    maxPlantedFlaws: z.number().int().min(1).max(50).optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    if (a.locked) {
      for (const field of ["context", "messageBudget", "modelTier"] as const) {
        if (a.enabled && a[field] === undefined) {
          ctx.addIssue({ code: "custom", path: [field], message: "is required when the assistant is locked" });
        }
      }
    }
    if (a.fallibleRate > 0) {
      if (!a.enabled) ctx.addIssue({ code: "custom", path: ["fallibleRate"], message: "needs the assistant enabled" });
      if (!a.locked) ctx.addIssue({ code: "custom", path: ["fallibleRate"], message: "needs locked: true" });
      if (a.style !== "proposes") ctx.addIssue({ code: "custom", path: ["fallibleRate"], message: 'needs style: "proposes"' });
      if (a.maxPlantedFlaws === undefined) ctx.addIssue({ code: "custom", path: ["maxPlantedFlaws"], message: "is required when fallibleRate is above 0" });
    }
  });

const templateSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,60}$/, "must be lower-case letters, digits and dashes"),
    name: z.string().min(1).max(80),
    summary: z.string().min(1).max(300),
    mode: z.enum(["bugfix", "staged", "any"]),
    /** Minutes, or null for no timer. */
    timeLimitMin: z.number().positive().max(24 * 60).nullable(),
    assistant: assistantSchema,
  })
  .strict();

export type Template = z.infer<typeof templateSchema>;
export type TemplateAssistant = Template["assistant"];

export class TemplateError extends Error {}

function describeIssue(issue: z.core.$ZodIssue): string {
  const where = issue.path.length ? issue.path.join(".") : "(the file)";
  return `${where}: ${issue.message}`;
}

/** Check one parsed file. Throws a TemplateError naming the file and the field. */
export function parseTemplate(raw: unknown, file: string): Template {
  const result = templateSchema.safeParse(raw);
  if (!result.success) {
    throw new TemplateError(`template ${file} is invalid: ${result.error.issues.map(describeIssue).join("; ")}`);
  }
  const expected = path.basename(file, ".json");
  if (result.data.id !== expected) {
    throw new TemplateError(`template ${file} is invalid: id "${result.data.id}" must equal the file name "${expected}"`);
  }
  return result.data;
}

/**
 * Read and check every `*.json` in the folder, sorted by file name. Any problem stops
 * here with a message naming the file. A missing folder is an error too: the server
 * ships five templates.
 */
export function loadTemplates(dir: string = config.templatesDir): Template[] {
  if (!fs.existsSync(dir)) throw new TemplateError(`the templates folder ${dir} does not exist`);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  const out: Template[] = [];
  const seen = new Set<string>();
  for (const f of files) {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    } catch (e) {
      throw new TemplateError(`template ${f} is not valid JSON: ${e instanceof Error ? e.message : e}`);
    }
    const t = parseTemplate(raw, f);
    if (seen.has(t.id)) throw new TemplateError(`template ${f} is invalid: the id "${t.id}" is used twice`);
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

// The shipped folder, read once, for code paths that were not given a list (tests that
// predate templates). The running server loads it at start instead (index.ts).
let shipped: Template[] | null = null;
export function shippedTemplates(): Template[] {
  shipped ??= loadTemplates(config.templatesDir);
  return shipped;
}

/** The order the picker shows them in: the five shipped ones first, in this order. */
const ORDER = ["bugfix-open-assistant", "bugfix-limited-assistant", "bugfix-untrusted-assistant", "staged-build", "free-practice"];
export function sortTemplates(list: Template[]): Template[] {
  const rank = (id: string) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);
  return [...list].sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
}

/** True when the assistant of this template may plant a flaw. Never say how often. */
export const mayBeWrong = (t: Template) => t.assistant.enabled && t.assistant.fallibleRate > 0;

/** The sentence every setup card and the chat use. */
export const mayBeWrongText = (fallible: boolean) =>
  fallible
    ? "In this round the assistant may sometimes give a plausible but wrong answer. It will not say when."
    : "The assistant is not made to give wrong answers in this round, but any AI can be wrong.";

/** What the browser may know about a template: the rules, never the rate or the cap. */
export interface PublicTemplate {
  id: string;
  name: string;
  summary: string;
  mode: Template["mode"];
  timeLimitMin: number | null;
  assistant: {
    enabled: boolean;
    locked: boolean;
    context: "full-repo" | "current-file" | null;
    /** undefined in the file means the configured default; reported here as "default". */
    messageBudget: number | null | "default";
    tier: "strong" | "weak" | null;
    style: "guide" | "proposes";
  };
  mayBeWrong: boolean;
  mayBeWrongText: string;
}

export function toPublicTemplate(t: Template): PublicTemplate {
  const a = t.assistant;
  return {
    id: t.id,
    name: t.name,
    summary: t.summary,
    mode: t.mode,
    timeLimitMin: t.timeLimitMin,
    assistant: {
      enabled: a.enabled,
      locked: a.locked,
      context: a.context ?? null,
      messageBudget: a.messageBudget === undefined ? "default" : a.messageBudget,
      tier: a.modelTier ?? null,
      style: a.style,
    },
    mayBeWrong: mayBeWrong(t),
    mayBeWrongText: mayBeWrongText(mayBeWrong(t)),
  };
}

/** The mode of a template fits a challenge's mode. "any" fits every challenge. */
export const modeFits = (t: Template, challengeMode: string) => t.mode === "any" || t.mode === challengeMode;

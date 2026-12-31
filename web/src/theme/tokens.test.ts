import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ansi, colors, editorColors, editorSurfaces, type ThemeName } from "./tokens";

const css = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "tokens.css"), "utf8");

function cssBlock(selector: string): Record<string, string> {
  const start = css.indexOf(selector + " {");
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6});/g)].map((m) => [m[1], m[2].toUpperCase()]));
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("tokens.css and tokens.ts agree", () => {
  it.each([
    ["light", ":root"],
    ["dark", ':root[data-theme="dark"]'],
  ] as const)("%s", (theme, selector) => {
    expect(cssBlock(selector)).toEqual(colors[theme]);
  });
});

/** [foreground, background, minimum ratio, what it is] */
type Pair = [keyof (typeof colors)["light"], keyof (typeof colors)["light"], number, string];
const TEXT = 4.5;
const NON_TEXT = 3;
const pairs: Pair[] = [
  ["ink", "bg", TEXT, "body text on page"],
  ["ink", "canvas", TEXT, "selected file in the tree"],
  ["text-2", "canvas", TEXT, "file names in the tree"],
  ["muted", "canvas", TEXT, "folders and top bar labels"],
  ["assist", "canvas", TEXT, "messages left in the top bar"],
  ["warn", "canvas", TEXT, "unsaved dot and countdown"],
  ["pass", "canvas", NON_TEXT, "score segments and sandbox dot"],
  ["ink", "surface", TEXT, "body text on panels"],
  ["ink", "sunken", TEXT, "text on tab strips and the tree"],
  ["ink", "accent-soft", TEXT, "selected file name"],
  ["text-2", "surface", TEXT, "secondary text"],
  ["text-2", "bg", TEXT, "secondary text on page"],
  ["muted", "bg", TEXT, "labels on page"],
  ["muted", "surface", TEXT, "labels on panels"],
  ["muted", "sunken", TEXT, "labels on tab strips"],
  ["lineno", "surface", TEXT, "editor line numbers"],
  ["code", "surface", TEXT, "code"],
  ["on-ink", "ink", TEXT, "inverse button text"],
  ["on-primary", "primary", TEXT, "primary button text"],
  ["on-primary", "primary-strong", TEXT, "primary button text on hover"],
  ["accent", "sunken", TEXT, "links on strips"],
  ["accent", "bg", TEXT, "links on page"],
  ["accent", "surface", TEXT, "links on panels"],
  ["accent-strong", "accent-soft", TEXT, "notice text"],
  ["pass", "surface", TEXT, "pass label"],
  ["pass", "pass-soft", TEXT, "pass badge"],
  ["fail", "surface", TEXT, "fail label"],
  ["fail", "fail-soft", TEXT, "fail badge"],
  ["fail", "sunken", TEXT, "fail label on strips"],
  ["warn", "surface", TEXT, "warning label"],
  ["warn", "warn-soft", TEXT, "warning notice"],
  ["syn-kw", "surface", TEXT, "keywords"],
  ["syn-fn", "surface", TEXT, "functions"],
  ["syn-str", "surface", TEXT, "strings"],
  ["syn-num", "surface", TEXT, "numbers"],
  ["syn-comment", "surface", TEXT, "comments"],
  ["syn-type", "surface", TEXT, "types"],
  ["assist", "surface", TEXT, "assistant label"],
  ["assist", "bg", TEXT, "assistant label on page"],
  ["assist", "sunken", TEXT, "assistant counter"],
  ["assist", "assist-soft", TEXT, "assistant chip"],
  ["accent", "accent-soft", NON_TEXT, "selected option border"],
  ["accent", "surface", NON_TEXT, "focus ring"],
  ["accent", "bg", NON_TEXT, "focus ring on page"],
  ["control-border", "surface", NON_TEXT, "input borders"],
  ["control-border", "bg", NON_TEXT, "input borders on page"],
  ["pass", "sunken", NON_TEXT, "sandbox status dot"],
  ["brand-gemini", "surface", NON_TEXT, "Gemini logo"],
  ["brand-claude", "surface", NON_TEXT, "Claude logo"],
  ["brand-django", "surface", NON_TEXT, "Django logo"],
  ["brand-spring", "surface", NON_TEXT, "Spring Boot logo"],
];

describe.each(["light", "dark"] as ThemeName[])("contrast in the %s theme", (theme) => {
  const c = colors[theme];
  it.each(pairs.map((p) => [p[3], ...p] as const))("%s", (_label, fg, bg, min) => {
    expect(contrast(c[fg], c[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
  });
  it.each(
    (["red", "green", "yellow", "blue", "magenta", "cyan", "white", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite"] as const).map((k) => [k]),
  )("terminal %s", (k) => {
    expect(contrast(ansi[theme][k], c.surface)).toBeGreaterThanOrEqual(TEXT);
  });
  it("terminal dim text", () => {
    expect(contrast(ansi[theme].brightBlack, c.surface)).toBeGreaterThanOrEqual(NON_TEXT);
  });
});

describe("the Rehearse logo", () => {
  const { light, dark } = colors;
  it.each([
    ["light: arrowhead on the page", light["brand-rehearse"], light.bg],
    ["light: arrowhead in the top bar", light["brand-rehearse"], light.canvas],
    ["dark: line on the page", dark["brand-rehearse"], dark.bg],
    ["dark: line in the top bar", dark["brand-rehearse"], dark.canvas],
  ])("%s", (_label, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(NON_TEXT);
  });
});

describe("the editor column's neutral dark surfaces", () => {
  it("tokens.css and tokens.ts agree", () => {
    expect(cssBlock(':root[data-theme="dark"] .center')).toEqual(Object.fromEntries(Object.entries(editorSurfaces.dark)));
  });
  describe.each(["light", "dark"] as ThemeName[])("contrast in the %s theme", (theme) => {
    const c = editorColors(theme);
    it.each(["ink", "code", "lineno", "muted", "text-2", "syn-kw", "syn-fn", "syn-type", "syn-str", "syn-num", "syn-comment", "pass", "fail", "warn", "accent"] as const)(
      "%s on the editor surface and its strips",
      (fg) => {
        expect(contrast(c[fg], c.surface), `${fg} on surface`).toBeGreaterThanOrEqual(TEXT);
        expect(contrast(c[fg], c["current-line"]), `${fg} on current line`).toBeGreaterThanOrEqual(TEXT);
        expect(contrast(c[fg], c.sunken), `${fg} on sunken`).toBeGreaterThanOrEqual(TEXT);
      },
    );
    it.each((["red", "green", "yellow", "blue", "magenta", "cyan", "white"] as const).map((k) => [k]))("terminal %s", (k) => {
      expect(contrast(ansi[theme][k], c.surface)).toBeGreaterThanOrEqual(TEXT);
    });
  });
});

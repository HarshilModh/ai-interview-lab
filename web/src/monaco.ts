// Bundle Monaco locally (no CDN) so the editor works offline.
import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import jsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";
import { editorColors, type ThemeName } from "./theme/tokens";

self.MonacoEnvironment = {
  getWorker(_id, label) {
    if (label === "json") return new jsonWorker();
    if (label === "typescript" || label === "javascript") return new tsWorker();
    return new editorWorker();
  },
};

// The browser has no node_modules, so type checking would flag every import.
// Keep syntax errors, drop semantic ones.
for (const d of [monaco.languages.typescript.typescriptDefaults, monaco.languages.typescript.javascriptDefaults]) {
  d.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
}

// Editor themes built from the design tokens, one per app theme.
function defineTheme(name: ThemeName) {
  const c = editorColors(name);
  const hex = (v: string) => v.replace("#", "");
  monaco.editor.defineTheme(`rehearse-${name}`, {
    base: name === "dark" ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      { token: "", foreground: hex(c.code) },
      { token: "keyword", foreground: hex(c["syn-kw"]) },
      { token: "type", foreground: hex(c["syn-type"]) },
      { token: "type.identifier", foreground: hex(c["syn-type"]) },
      { token: "identifier.function", foreground: hex(c["syn-fn"]) },
      { token: "string", foreground: hex(c["syn-str"]) },
      { token: "string.escape", foreground: hex(c["syn-num"]) },
      { token: "string.key.json", foreground: hex(c["syn-fn"]) },
      { token: "string.value.json", foreground: hex(c["syn-str"]) },
      { token: "number", foreground: hex(c["syn-num"]) },
      { token: "comment", foreground: hex(c["syn-comment"]), fontStyle: "italic" },
      { token: "regexp", foreground: hex(c["syn-num"]) },
      { token: "delimiter", foreground: hex(c["text-2"]) },
    ],
    colors: {
      "editor.background": c.surface,
      "editor.foreground": c.code,
      "editorLineNumber.foreground": c.lineno,
      "editorLineNumber.activeForeground": c.accent,
      "editorCursor.foreground": c.accent,
      "editor.selectionBackground": c.selection,
      "editor.inactiveSelectionBackground": c["line-soft"],
      "editor.lineHighlightBackground": c["current-line"],
      "editor.lineHighlightBorder": c["current-line"],
      "editorIndentGuide.background1": c["line-soft"],
      "editorIndentGuide.activeBackground1": c["line-strong"],
      "editorWhitespace.foreground": c["line-strong"],
      "editorBracketMatch.background": c["accent-soft"],
      "editorBracketMatch.border": c.accent,
      "editorWidget.background": c.surface,
      "editorWidget.border": c.line,
      // Brackets cycle ink, blue and rose, so nesting reads at a glance.
      "editorBracketHighlight.foreground1": c.accent,
      "editorBracketHighlight.foreground2": c["syn-fn"],
      "editorBracketHighlight.foreground3": c["syn-kw"],
      "editorBracketHighlight.foreground4": c.accent,
      "editorBracketHighlight.foreground5": c["syn-fn"],
      "editorBracketHighlight.foreground6": c["syn-kw"],
      "editorBracketHighlight.unexpectedBracket.foreground": c.fail,
      "editorBracketPairGuide.activeBackground1": c.accent + "80",
      "editorBracketPairGuide.activeBackground2": c["syn-fn"] + "80",
      "editorBracketPairGuide.activeBackground3": c["syn-kw"] + "80",
      // Search hits use an ink tint with an outline on the current one.
      "editor.findMatchBackground": c.hl + "40",
      "editor.findMatchBorder": c.hl,
      "editor.findMatchHighlightBackground": c.hl + "22",
      "editor.wordHighlightBackground": c["accent-soft"],
      "editor.wordHighlightStrongBackground": c["accent-soft"],
      "editor.selectionHighlightBackground": c.accent + "22",
      "editorError.foreground": c.fail,
      "editorWarning.foreground": c.warn,
      "editorInfo.foreground": c.accent,
      "editorOverviewRuler.border": c.line,
      "editorGutter.background": c.surface,
      "editorSuggestWidget.background": c.surface,
      "editorSuggestWidget.border": c.line,
      "editorSuggestWidget.foreground": c.code,
      "editorSuggestWidget.selectedBackground": c["accent-soft"],
      "editorSuggestWidget.highlightForeground": c.accent,
      "editorHoverWidget.background": c.surface,
      "editorHoverWidget.border": c.line,
      "list.hoverBackground": c["current-line"],
      "list.activeSelectionBackground": c["accent-soft"],
      "list.activeSelectionForeground": c.ink,
      "list.highlightForeground": c.accent,
      "input.background": c.sunken,
      "input.border": c["control-border"],
      "scrollbarSlider.background": c["line-strong"] + "99",
      "scrollbarSlider.hoverBackground": c["line-strong"],
      "scrollbar.shadow": c.surface + "00",
      "focusBorder": c.accent,
    },
  });
}
defineTheme("light");
defineTheme("dark");

loader.config({ monaco });

export { monaco };

const LANGUAGES: Record<string, string> = {
  ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  json: "json", md: "markdown", py: "python", java: "java", xml: "xml", yml: "yaml", yaml: "yaml",
  html: "html", css: "css", sql: "sql", sh: "shell",
};

export function languageFor(path: string): string {
  return LANGUAGES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "plaintext";
}

/**
 * The Monaco language for a fenced code block's label (```ts, ```bash, ```json...), matched
 * against Monaco's own names, aliases and file extensions. Anything unknown is plain text.
 */
export function languageForFence(lang: string | null): string {
  if (!lang) return "plaintext";
  const want = lang.toLowerCase();
  const found = monaco.languages
    .getLanguages()
    .find((l) => l.id === want || l.aliases?.some((a) => a.toLowerCase() === want) || l.extensions?.includes(`.${want}`));
  return found?.id ?? "plaintext";
}

/** One coloured piece of a line of code. `kind` null means the default code colour. */
export interface CodePiece {
  text: string;
  kind: "kw" | "fn" | "type" | "str" | "num" | "cmt" | null;
}

// Monaco's token names to the six colours the editor theme uses (the rules in defineTheme above).
function kindOf(token: string): CodePiece["kind"] {
  if (token.startsWith("keyword")) return "kw";
  if (token.startsWith("type")) return "type";
  if (token.startsWith("identifier.function")) return "fn";
  if (token.startsWith("string.escape")) return "num";
  if (token.startsWith("string")) return "str";
  if (token.startsWith("number") || token.startsWith("regexp")) return "num";
  if (token.startsWith("comment")) return "cmt";
  return null;
}

/**
 * Colour a block of code with Monaco's own tokenizer, one array of pieces per line.
 * The result is plain data, not HTML, so the screen builds ordinary elements from it and
 * the colours come from CSS variables: they follow the theme without tokenizing again.
 * Returns null for a language Monaco does not know (the block is shown uncoloured).
 */
export async function colorCode(code: string, lang: string | null): Promise<CodePiece[][] | null> {
  const id = languageForFence(lang);
  if (id === "plaintext") return null;
  // Monaco loads a language's tokenizer on first use. colorize() waits for that to finish;
  // its output is not needed, only the loaded tokenizer, which tokenize() then uses at once.
  await monaco.editor.colorize("", id, {});
  const rows = monaco.editor.tokenize(code, id);
  return code.split(/\r\n|\r|\n/).map((line, i) => {
    const tokens = rows[i] ?? [];
    if (tokens.length === 0) return [{ text: line, kind: null }];
    return tokens
      .map((t, k) => ({ text: line.slice(t.offset, tokens[k + 1]?.offset ?? line.length), kind: kindOf(t.type) }))
      .filter((piece) => piece.text !== "");
  });
}

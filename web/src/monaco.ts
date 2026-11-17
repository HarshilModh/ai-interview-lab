// Bundle Monaco locally (no CDN) so the editor works offline.
import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import jsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";
import { colors, type ThemeName } from "./theme/tokens";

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
  const c = colors[name];
  const hex = (v: string) => v.replace("#", "");
  monaco.editor.defineTheme(`rehearse-${name}`, {
    base: name === "dark" ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      { token: "", foreground: hex(c.code) },
      { token: "keyword", foreground: hex(c["syn-kw"]) },
      { token: "type", foreground: hex(c["syn-fn"]) },
      { token: "type.identifier", foreground: hex(c["syn-fn"]) },
      { token: "identifier.function", foreground: hex(c["syn-fn"]) },
      { token: "string", foreground: hex(c["syn-str"]) },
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
      "editorLineNumber.activeForeground": c.ink,
      "editorCursor.foreground": c.accent,
      "editor.selectionBackground": c.selection,
      "editor.inactiveSelectionBackground": c["line-soft"],
      "editor.lineHighlightBackground": c.sunken,
      "editor.lineHighlightBorder": c.sunken,
      "editorIndentGuide.background1": c["line-soft"],
      "editorIndentGuide.activeBackground1": c["line-strong"],
      "editorWhitespace.foreground": c["line-strong"],
      "editorBracketMatch.background": c["accent-soft"],
      "editorBracketMatch.border": c.accent,
      "editorWidget.background": c.surface,
      "editorWidget.border": c.line,
      "scrollbarSlider.background": c["line-strong"] + "99",
      "scrollbarSlider.hoverBackground": c["line-strong"],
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

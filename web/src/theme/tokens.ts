/**
 * Colour tokens of the Rehearse system (DESIGN.md), in both themes (dark is primary).
 *
 * tokens.css is what the interface uses; this file mirrors its colours for
 * the code editor and the terminal, which cannot read CSS variables. The
 * test in tokens.test.ts fails if the two disagree.
 */
export type ThemeName = "light" | "dark";

export const colors = {
  light: {
    bg: "#FFFFFF",
    canvas: "#EDF3FC",
    surface: "#FFFFFF",
    sunken: "#F7F9FC",
    band: "#EDF1F7",
    line: "#E3E8EF",
    "line-soft": "#EEF1F6",
    "line-strong": "#CFD7E3",
    "control-border": "#6F7A8D",
    ink: "#0B1220",
    "on-ink": "#FFFFFF",
    "ink-hover": "#232D40",
    "text-2": "#2F3A4E",
    muted: "#566176",
    lineno: "#5F6B80",
    code: "#162033",
    accent: "#0B1220",
    "accent-strong": "#2F3A4E",
    "accent-soft": "#F1F4F9",
    selection: "#D3E2FB",
    primary: "#0B1220",
    "on-primary": "#FFFFFF",
    "primary-hover": "#232D40",
    "primary-focus": "#2F3A4E",
    "primary-strong": "#232D40",
    pass: "#1B7A3E",
    "pass-soft": "#E6F3EA",
    fail: "#B8312C",
    "fail-soft": "#FAE9E7",
    warn: "#8A6100",
    "warn-soft": "#FBF0D6",
    "syn-kw": "#B0286F",
    "syn-fn": "#1F55C9",
    "syn-str": "#17703F",
    "syn-num": "#A04800",
    "brand-rehearse": "#E8421C",
    assist: "#2F6B69",
    "assist-soft": "#E3F0EF",
    "brand-gemini": "#3186FF",
    "brand-gemini-green": "#08B962",
    "brand-gemini-red": "#F94543",
    "brand-gemini-yellow": "#FABC12",
    "brand-claude": "#D97757",
    "brand-django": "#0C4B33",
    "brand-spring": "#5B9A32",
    hl: "#0B1220",
    "syn-type": "#0E6E66",
    "syn-comment": "#5F6B80",
  },
  dark: {
    bg: "#08090A",
    canvas: "#08090A",
    surface: "#111214",
    sunken: "#161719",
    band: "#1C1D20",
    line: "#222327",
    "line-soft": "#1A1B1E",
    "line-strong": "#2E3035",
    "control-border": "#5E626A",
    ink: "#F7F8F8",
    "on-ink": "#08090A",
    "ink-hover": "#E2E4E7",
    "text-2": "#D0D3D8",
    muted: "#8A8F98",
    lineno: "#7D828B",
    code: "#C8CCD4",
    accent: "#F7F8F8",
    "accent-strong": "#FFFFFF",
    "accent-soft": "#1F2023",
    selection: "#2B2E34",
    primary: "#F7F8F8",
    "on-primary": "#08090A",
    "primary-hover": "#FFFFFF",
    "primary-focus": "#D0D3D8",
    "primary-strong": "#E2E4E7",
    pass: "#4CC27A",
    "pass-soft": "#0F2418",
    fail: "#FF7F7A",
    "fail-soft": "#2A1717",
    warn: "#F0B84A",
    "warn-soft": "#2A2212",
    "syn-kw": "#C678DD",
    "syn-fn": "#61AFEF",
    "syn-str": "#98C379",
    "syn-num": "#D19A66",
    "brand-rehearse": "#FF5630",
    assist: "#7FB0AE",
    "assist-soft": "#142222",
    "brand-gemini": "#3186FF",
    "brand-gemini-green": "#08B962",
    "brand-gemini-red": "#F94543",
    "brand-gemini-yellow": "#FABC12",
    "brand-claude": "#D97757",
    "brand-django": "#44B78B",
    "brand-spring": "#6DB33F",
    hl: "#F7F8F8",
    "syn-type": "#E5C07B",
    "syn-comment": "#7F848E",
  },
} as const satisfies Record<ThemeName, Record<string, string>>;

/**
 * Surfaces of the editor column (code, tabs, tests, terminal). Dark is plain
 * neutral, without the slate tint of the rest of the app; light is unchanged.
 * Mirrors `:root[data-theme="dark"] .center` in tokens.css.
 */
export const editorSurfaces = {
  light: {
    surface: colors.light.surface,
    sunken: colors.light.sunken,
    band: colors.light.band,
    line: colors.light.line,
    "line-soft": colors.light["line-soft"],
    "line-strong": colors.light["line-strong"],
    selection: colors.light.selection,
    lineno: colors.light.lineno,
    "current-line": colors.light.sunken,
  },
  dark: {
    surface: "#111214",
    sunken: "#0E0F11",
    band: "#1A1B1E",
    line: "#1F2023",
    "line-soft": "#18191B",
    "line-strong": "#2C2E33",
    selection: "#2B2E34",
    lineno: "#7D828B",
    "current-line": "#16171A",
  },
} as const;

/** The full palette as the editor column sees it: the theme's colours with its own surfaces. */
export function editorColors(name: ThemeName) {
  return { ...colors[name], ...editorSurfaces[name] };
}

/** The terminal's sixteen colours, tuned to read on each theme's surface. */
export const ansi = {
  light: {
    black: "#1B1C1F", red: "#C4313D", green: "#1E7F52", yellow: "#9A5300",
    blue: "#2F5BEA", magenta: "#8B2FC9", cyan: "#0F6E80", white: "#5C6068",
    brightBlack: "#5C6068", brightRed: "#A8232F", brightGreen: "#17703F", brightYellow: "#7A4200",
    brightBlue: "#1E3FB0", brightMagenta: "#6E1FA3", brightCyan: "#0B5866", brightWhite: "#1B1C1F",
  },
  dark: {
    black: "#3F4451", red: "#E06C75", green: "#98C379", yellow: "#E5C07B",
    blue: "#61AFEF", magenta: "#C678DD", cyan: "#56B6C2", white: "#C8CCD4",
    brightBlack: "#7F848E", brightRed: "#F28B93", brightGreen: "#B1D99A", brightYellow: "#F0D197",
    brightBlue: "#8CC5F5", brightMagenta: "#D7A1E7", brightCyan: "#7FCAD3", brightWhite: "#F7F8F8",
  },
} as const;

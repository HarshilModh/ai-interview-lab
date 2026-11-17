/**
 * Colour tokens for the Paper design system, in both themes.
 *
 * tokens.css is what the interface uses; this file mirrors its colours for
 * the code editor and the terminal, which cannot read CSS variables. The
 * test in tokens.test.ts fails if the two disagree.
 */
export type ThemeName = "light" | "dark";

export const colors = {
  light: {
    bg: "#FBFBFA",
    surface: "#FFFFFF",
    sunken: "#F6F6F4",
    band: "#F3F3F0",
    line: "#E4E4E0",
    "line-soft": "#EFEFEC",
    "line-strong": "#D5D5D0",
    "control-border": "#8A8E96",
    ink: "#1B1C1F",
    "on-ink": "#FFFFFF",
    "ink-hover": "#33353A",
    "text-2": "#3A3D43",
    muted: "#5C6068",
    lineno: "#696D76",
    code: "#24262B",
    accent: "#2F5BEA",
    "accent-strong": "#1E3FB0",
    "accent-soft": "#E8EDFD",
    selection: "#CCD8FB",
    pass: "#1E7F52",
    "pass-soft": "#EEF8F2",
    fail: "#C4313D",
    "fail-soft": "#FBEAEC",
    warn: "#9A5300",
    "warn-soft": "#FBF0E1",
    "syn-kw": "#8B2FC9",
    "syn-fn": "#1F55C9",
    "syn-str": "#17703F",
    "syn-num": "#9A5300",
    "syn-comment": "#696D76",
  },
  dark: {
    bg: "#141413",
    surface: "#1C1C1A",
    sunken: "#181816",
    band: "#171715",
    line: "#2E2E2B",
    "line-soft": "#262624",
    "line-strong": "#3C3C38",
    "control-border": "#77776F",
    ink: "#F2F2EE",
    "on-ink": "#141413",
    "ink-hover": "#DCDCD6",
    "text-2": "#C9C9C2",
    muted: "#A3A39B",
    lineno: "#8E8E86",
    code: "#DDDDD6",
    accent: "#8CA6FF",
    "accent-strong": "#B3C4FF",
    "accent-soft": "#232A4A",
    selection: "#2E3D73",
    pass: "#5CC08A",
    "pass-soft": "#17291F",
    fail: "#FF8085",
    "fail-soft": "#331C1E",
    warn: "#E9A84B",
    "warn-soft": "#2D2416",
    "syn-kw": "#C79BF2",
    "syn-fn": "#8FB0FF",
    "syn-str": "#6FCB97",
    "syn-num": "#E9A84B",
    "syn-comment": "#8E8E86",
  },
} as const satisfies Record<ThemeName, Record<string, string>>;

/** The terminal's sixteen colours, tuned to read on each theme's surface. */
export const ansi = {
  light: {
    black: "#1B1C1F", red: "#C4313D", green: "#1E7F52", yellow: "#9A5300",
    blue: "#2F5BEA", magenta: "#8B2FC9", cyan: "#0F6E80", white: "#5C6068",
    brightBlack: "#5C6068", brightRed: "#A8232F", brightGreen: "#17703F", brightYellow: "#7A4200",
    brightBlue: "#1E3FB0", brightMagenta: "#6E1FA3", brightCyan: "#0B5866", brightWhite: "#1B1C1F",
  },
  dark: {
    black: "#3C3C38", red: "#FF8085", green: "#5CC08A", yellow: "#E9A84B",
    blue: "#8CA6FF", magenta: "#C79BF2", cyan: "#6FC7D6", white: "#DDDDD6",
    brightBlack: "#8E8E86", brightRed: "#FFA3A7", brightGreen: "#7FD4A4", brightYellow: "#F2C27A",
    brightBlue: "#B3C4FF", brightMagenta: "#DAB8F7", brightCyan: "#9ADBE6", brightWhite: "#F2F2EE",
  },
} as const;

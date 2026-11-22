import { useCallback, useEffect, useState } from "react";
import type { ThemeName } from "./tokens";

/** Where the candidate's explicit choice is kept. index.html reads the same key. */
export const THEME_KEY = "rehearse.theme";

function storedChoice(): ThemeName | null {
  try {
    const v = window.localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null; // storage blocked: use the default
  }
}

/** Used until the candidate chooses. */
export const DEFAULT_THEME: ThemeName = "dark";

/**
 * The active theme. Dark until the candidate picks one (DESIGN.md is a dark
 * system); the pick is remembered on this browser when storage allows.
 */
export function useTheme(): { theme: ThemeName; toggle: () => void } {
  const [choice, setChoice] = useState<ThemeName | null>(storedChoice);
  const theme = choice ?? DEFAULT_THEME;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggle = useCallback(() => {
    const next: ThemeName = theme === "dark" ? "light" : "dark";
    // Fade colours for a moment so the switch does not flash; removed again so
    // ordinary hover and focus transitions are not slowed.
    const root = document.documentElement;
    root.classList.add("theme-fade");
    window.setTimeout(() => root.classList.remove("theme-fade"), 400);
    setChoice(next);
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      /* storage blocked: the choice lasts for this session */
    }
  }, [theme]);

  return { theme, toggle };
}

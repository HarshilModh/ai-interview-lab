import { useCallback, useEffect, useState } from "react";
import type { ThemeName } from "./tokens";

/** Where the candidate's explicit choice is kept. index.html reads the same key. */
export const THEME_KEY = "rehearse.theme";

function storedChoice(): ThemeName | null {
  try {
    const v = window.localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null; // storage blocked: follow the system
  }
}

function systemTheme(): ThemeName {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

/**
 * The active theme. Follows the system until the candidate picks one; the
 * pick is remembered on this browser when storage allows.
 */
export function useTheme(): { theme: ThemeName; toggle: () => void } {
  const [choice, setChoice] = useState<ThemeName | null>(storedChoice);
  const [system, setSystem] = useState<ThemeName>(systemTheme);
  const theme = choice ?? system;

  useEffect(() => {
    let mq: MediaQueryList | null = null;
    const onChange = (e: MediaQueryListEvent) => setSystem(e.matches ? "dark" : "light");
    // Some environments change the preference without firing "change";
    // re-reading it when the window comes back covers them.
    const recheck = () => setSystem(systemTheme());
    try {
      mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", onChange);
    } catch {
      /* no media queries: stay on the initial value */
    }
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      mq?.removeEventListener("change", onChange);
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, []);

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

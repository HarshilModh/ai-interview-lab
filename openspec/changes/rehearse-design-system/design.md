# Design

## Context

- The web app is React with plain CSS: `web/src/styles.css` (about 110 lines, dark-only, ten colour variables), inline class names in nine components, Monaco with the built-in `vs-dark` theme, and xterm with a hard-coded dark theme in `TerminalPanel.tsx`.
- The approved design lives on the Rehearse design canvas: the Paper workspace and report artboards, the Paper landing page (which already carries the full light and dark token set as CSS variables), and the logo artboard.
- The app runs locally and must work offline after setup; today it loads no external assets except what Vite bundles.

See proposal.md for motivation.

## Goals / Non-Goals

**Goals:**
- One source of truth for colour and type, used by CSS, Monaco and xterm.
- Every existing screen matches the approved Paper artboards in both themes.
- No behaviour changes beyond the theme toggle and the name.

**Non-Goals:**
- A component library or Storybook; components stay as they are, restyled.
- CSS-in-JS or Tailwind. Plain CSS with custom properties is enough and keeps the diff readable.
- Restyling the landing page, which is not part of the app.

## Decisions

### Tokens

`web/src/theme/tokens.css` declares every token on `:root` (light) and again on `:root[data-theme="dark"]`. Names and values are the ones the landing page already uses, so canvas and code agree:

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#FBFBFA` | `#141413` | page |
| `--surface` | `#FFFFFF` | `#1C1C1A` | panels, editor |
| `--sunken` | `#F6F6F4` | `#181816` | tree, tab strips, hover |
| `--line` / `--line-soft` / `--line-strong` | `#E4E4E0` / `#EFEFEC` / `#D5D5D0` | `#2E2E2B` / `#262624` / `#3C3C38` | borders |
| `--ink` | `#1B1C1F` | `#F2F2EE` | text, primary button |
| `--on-ink` | `#FFFFFF` | `#141413` | text on primary button |
| `--text-2` / `--muted` | `#3A3D43` / `#5C6068` | `#C9C9C2` / `#A3A39B` | secondary text |
| `--accent` / `--accent-strong` / `--accent-soft` | `#2F5BEA` / `#1E3FB0` / `#E8EDFD` | `#8CA6FF` / `#B3C4FF` / `#232A4A` | links, focus, selection |
| `--pass` / `--fail` / `--warn` | `#1E7F52` / `#C4313D` / `#9A5300` | `#5CC08A` / `#FF8085` / `#E9A84B` | status |

Plus spacing (4 px steps), radii (4, 6, 8, 12), two shadows, type sizes (12, 13, 14, 16, 20, 26), and syntax colours. A small `tokens.ts` mirrors the colour values for Monaco and xterm, which cannot read CSS variables; a unit test fails if the two files disagree.

Alternative considered: read computed CSS variables at runtime for Monaco and xterm. Rejected because it ties theme switching to style recalculation timing.

### Theme state

- `index.html` contains a tiny inline script that reads the stored choice (`localStorage` key `rehearse.theme`, wrapped in try/catch) and sets `data-theme` on `<html>` before CSS loads, so the first paint is right. With no stored choice it follows `prefers-color-scheme`.
- `useTheme()` holds the choice (`system`, `light` or `dark`), listens to the media query while on `system`, writes `data-theme`, and calls Monaco's `editor.setTheme` and each terminal's `options.theme`.
- The toggle switches between light and dark explicitly. Returning to "follow system" is not offered in the interface for now; clearing site data does it.

### Monaco and xterm themes

Two Monaco themes, `rehearse-light` and `rehearse-dark`, defined with `defineTheme` from `tokens.ts`: editor background `--surface`, line numbers in a contrast-checked grey, and the syntax colours from the approved artboards. xterm gets matching `ITheme` objects, including a sixteen-colour palette tuned so default `ls --color` and Jest output meet contrast in both themes. Switching theme calls `setTheme` and sets `term.options.theme`; neither recreates the editor or terminal, so state survives.

### Fonts

`@fontsource-variable/geist` and `@fontsource-variable/geist-mono` imported in `main.tsx`. Vite bundles the font files, so they load from the app's own origin and work offline. Body 13–14 px, code 12.5–13 px, as in the artboards.

### Logo and favicon

`web/public/favicon.svg` uses the small-size loop R (thicker strokes) and a `prefers-color-scheme` media query inside the SVG so the tab icon reads on light and dark browser chrome; `favicon-32.png` is the fallback. A `Logo` component renders the mark with `currentColor` for the stem and leg and `var(--accent)` for the loop.

### Restyle approach

Replace `styles.css` with `theme/tokens.css` plus `theme/components.css`, keeping the existing class names where they still fit so component diffs stay small. Each screen is checked against its artboard in both themes. Layout changes match the artboards: tab strips on `--sunken`, the active file in `--accent-soft`, ticket rows separated by rules instead of boxes, and the protected-file notice in `--accent-soft`.

### Rename

User-facing text, `index.html` title, README, PLAN.md title and references, and the root `package.json` name. Internal identifiers (image `interview-sandbox`, labels `ai-interview-lab=1`, volume `lab-deps-*`, the `attempt-` prefix) stay, because changing them would orphan existing containers and volumes for no user-visible benefit.

### Verification

- **Contrast:** a script measures every token pair the components use, in both themes, and fails under the thresholds in the spec.
- **Visual:** the browser pane at 1440 px compared with each artboard, in both themes, plus 768 px for wrapping.
- **Behaviour:** the existing server tests and a browser pass of the practice-ide scenarios, with the theme toggled mid-attempt.

## Risks / Trade-offs

- [Monaco's built-in tokens do not cover every TypeScript scope the artboards colour] → Match keywords, functions, strings, numbers and comments; accept Monaco's defaults for the rest and check contrast.
- [A theme switch during a running Jest output could leave older terminal lines in old colours] → xterm repaints the viewport on theme change; scrollback colours stay as rendered, which is acceptable.
- [Bundled fonts add about 100 KB] → Variable fonts, Latin subset only.
- [A restyle can hide behavioural regressions] → The change is CSS and theme plumbing only, and the existing tests and browser scenarios are rerun.

## Migration Plan

No data or server migration. Rollback is reverting the web files.

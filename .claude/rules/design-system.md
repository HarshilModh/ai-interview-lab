---
paths:
  - "web/src/**/*.tsx"
  - "web/src/**/*.ts"
  - "web/src/**/*.css"
  - "app/**/*.tsx"
  - "src/app/**/*.tsx"
  - "components/**/*.tsx"
  - "src/components/**/*.tsx"
---

# Design system

The app's UI follows `@DESIGN.md`. Treat it as the source of truth for colour, type, radius, spacing, elevation and component styling.

This project is Vite + React with plain CSS (no Tailwind, no Next.js). The design tokens live in:

- `web/src/theme/tokens.css`: every colour, font, type, spacing, radius and elevation token, for both themes.
- `web/src/theme/tokens.ts`: the same colours for Monaco and xterm, which cannot read CSS variables. `tokens.test.ts` fails if the two files disagree or if a text pair drops below WCAG AA.
- `web/src/theme/components.css`: shared primitives (buttons, inputs, badges, cards, panels).
- `web/src/theme/motion.css`: motion and finishing details.
- `web/src/theme/finish.css`: the finish shared with the landing page; loaded last, so its rules win.

## Rules

1. **Use tokens, never raw values.** Write `var(--surface)`, `var(--line)`, `var(--primary)`, `var(--rounded-md)`, `var(--type-body-sm)`, `var(--spacing-md)` and so on. Do not write hex, `rgb()` or `hsl()` colours in components or CSS outside `tokens.css`. If a value is missing, add a token to `tokens.css` (and to `tokens.ts` if it is a colour) rather than hardcoding it.
2. **No brand hue.** `--primary` is solid ink for the one main action per view; `--accent` is ink for links, active tabs, score segments and the focus ring. `--assist` (teal) marks the AI assistant only. Pass, fail and warn are product states only. `--brand-rehearse` (orange) is for the logo only. Do not add a decorative colour; use `--marker` (a soft ink band) to highlight a few words. Colour otherwise lives in the code (syntax and file glyphs), and in the light landing page's painted backdrop behind product windows (`site/sky.webp` over `--art-2`, only in `.scene` and `.stage-sky`). The editor column keeps plain neutral dark surfaces (`:root[data-theme="dark"] .center`).
3. **Floating panels on a near-black canvas** (after Linear and CodeRabbit): the top bar and file tree sit on `--canvas` (near-black in dark, pale sky blue in light); the editor, tests/terminal, task, chat and explain panels are rounded `--surface` panels with a `--hairline` edge and `--shadow-win`, lit from the top with `--lit`, 6px apart. Lists are one panel of hairline-ruled rows, not stacked boxes. Use translucent `--fill-1/2/3` for hover, active and segmented states and `--hairline` / `--hairline-strong` for soft borders instead of hard boxes. Inputs keep `--control-border` (3:1). Use `--shadow-*` only for dialogs and popovers.
4. **Radius:** buttons, inputs and tabs `--rounded-md` (8px); tree rows and tags `--rounded-sm` (6px); cards and panels `--rounded-lg` (12px); floating cards `--rounded-xl` (16px); score segments `--rounded-xs`; status pills `--rounded-pill`. Do not pill-round buttons.
5. **Type:** Geist via `--font-display` / `--font-text`, display weight 540 with negative tracking (`--tracking-*`), body 400. `--font-mono` carries every number, ID, measurement and score; never use it on prose. Panel heads and section labels are quiet sentence case in `--font-text`.
6. **Icons:** use the SVG icon family in `web/src/components/Icons.tsx` (one stroke weight, 16px grid). Add new icons there in the same style. Never use emoji or Unicode glyphs (▸ ✓ × ↻) as icons.
7. **Both themes:** dark (near-black) is the default and primary theme; light (pure white page, deep navy ink, cool lines) is the second. Every change must read correctly in both. Check contrast through `tokens.test.ts` when adding colour pairs.
8. **Motion:** follow `motion.css`; every movement must respect `prefers-reduced-motion`.
9. **Do not change behaviour while restyling:** keep component props, ARIA labels and copy unless the task asks for it.

## Landing page

`site/styles.css` repeats the colour tokens in its first lines (it is plain CSS with no build). Change both files together.

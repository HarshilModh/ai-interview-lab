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

## Rules

1. **Use tokens, never raw values.** Write `var(--surface)`, `var(--line)`, `var(--primary)`, `var(--rounded-md)`, `var(--type-body-sm)`, `var(--spacing-md)` and so on. Do not write hex, `rgb()` or `hsl()` colours in components or CSS outside `tokens.css`. If a value is missing, add a token to `tokens.css` (and to `tokens.ts` if it is a colour) rather than hardcoding it.
2. **Lavender is scarce.** `--primary` is for the primary call to action and the brand mark only. `--accent` is lavender for text: links and the focus ring. Do not use either as a section background, card fill or decoration.
3. **Depth comes from the surface ladder and hairlines,** not shadows: `--bg` (canvas) → `--surface` (surface-1) → `--sunken` (surface-2) → `--band` (surface-3), with `--line` / `--line-strong` borders. Use `--shadow-*` only for floating layers (dialogs, popovers).
4. **Radius:** buttons and inputs `--rounded-md` (8px); cards `--rounded-lg` (12px); product panels `--rounded-xl` (16px); status pills `--rounded-pill`. Do not pill-round buttons.
5. **Type:** one family voice (Geist via `--font-display` / `--font-text`), display weight 600 with negative tracking (`--tracking-*`), body 400. `--font-mono` is for code, IDs and measurements only, not for decoration.
6. **Icons:** use the SVG icon family in `web/src/components/Icons.tsx` (one stroke weight, 16px grid). Add new icons there in the same style. Never use emoji or Unicode glyphs (▸ ✓ × ↻) as icons.
7. **Both themes:** dark is the default and primary theme; the light theme is derived from DESIGN.md's inverse surfaces. Every change must read correctly in both. Check contrast through `tokens.test.ts` when adding colour pairs.
8. **Motion:** follow `motion.css`; every movement must respect `prefers-reduced-motion`.
9. **Do not change behaviour while restyling:** keep component props, ARIA labels and copy unless the task asks for it.

## Known, deliberate deviations from DESIGN.md

- Lavender text uses `--accent` (#828FFF dark, #4C57C2 light) because DESIGN.md's #5E6AD2 is under 4.5:1 as text.
- The primary button darkens on hover (`--primary-strong`) because white on DESIGN.md's #828FFF hover is under 3:1.
- The app keeps a light theme, which DESIGN.md does not have, by the product owner's decision.
- Fail, warn and syntax colours are product states, which DESIGN.md lists as a known gap.

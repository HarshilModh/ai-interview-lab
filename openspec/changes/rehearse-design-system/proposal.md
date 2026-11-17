# Proposal

## Why

The app's look is placeholder CSS written to get the vertical slice working: a dark-only palette, one stylesheet without tokens, and default editor and terminal themes. A design has now been chosen and approved on the design canvas: the Paper direction in light and dark, the product name Rehearse, and the loop-R logo. Milestone 3 is about to add the explain step and the report, the screens candidates will judge the product by, so the system they are built with should exist first.

## What Changes

- **Paper design system in code.** Colour, type, spacing, radius and shadow tokens as CSS custom properties, with a light and a dark theme, and the shared component styles the screens use (buttons, tabs, panels, file tree rows, ticket rows, test result rows, notices, dialogs, badges, inputs).
- **Light and dark themes.** The app follows the operating system's setting until the candidate picks one with a toggle in the top bar; the choice is remembered on that browser. The code editor and terminal switch with the rest of the interface.
- **Restyle of every current screen** to the approved designs: challenge picker, top bar, file tree, editor tabs, bottom panel with tests and terminals, task panel, blocking notices and the end-attempt dialog.
- **Self-hosted fonts.** Geist and Geist Mono are bundled so the app keeps working offline.
- **Rename to Rehearse** in everything a person reads: the interface, page title, README, PLAN.md and the root package name.
- **Logo.** The loop-R mark in the top bar and challenge picker, and as the favicon, with a simplified small-size version.
- **Accessibility floor.** Every text and control colour meets 4.5:1 (3:1 for large text and non-text indicators) in both themes, focus is always visible, and motion respects the reduced-motion setting.

Out of scope:

- The marketing landing page. It is designed, but it is a separate public site rather than part of the local app; it moves into code with the launch work.
- New screens. The explain step and the report are built by `finish-and-scorecard`, which should be applied after this change and use its components.
- Internal identifiers: the sandbox image name, container labels, volume names and the repository folder keep their current names, so no setup rerun or migration is needed.
- The assistant panel (milestone 4) beyond reserving its tab in the right column.

Builds the approved design on the Rehearse design canvas (Paper direction). Related: `PLAN.md` section 10 (UI).

## Capabilities

### New Capabilities

- `appearance`: themes, the theme choice and its persistence, the product's name and logo, typography and the accessibility floor that every screen meets.

### Modified Capabilities

- `practice-ide`: the top bar gains a theme toggle and the logo; the editor and terminal follow the theme.

## Impact

- Web: new `web/src/theme/` (tokens and theme logic) and a component stylesheet replacing `styles.css`; every component in `web/src/components/` restyled; Monaco and xterm themes; `index.html` (title, favicon, theme set before first paint).
- New dependencies: `@fontsource-variable/geist` and `@fontsource-variable/geist-mono` (web).
- New static assets: favicon SVG and a 32 px PNG fallback.
- Docs: README and PLAN.md renamed; root `package.json` name becomes `rehearse`.
- No server, sandbox or data changes.
- Milestones 1 and 2 are still uncommitted on `feat/vertical-slice`; committing them before applying this change is recommended, since the restyle touches nearly every web file.

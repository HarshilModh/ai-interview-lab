# Tasks

## 1. Tokens and theme state

- [x] 1.1 Add `web/src/theme/tokens.css` (light on `:root`, dark on `[data-theme="dark"]`, spacing, radii, shadows, type sizes, syntax colours) and `tokens.ts` mirroring the colours; verify with a unit test that the two agree on every colour.
- [x] 1.2 Add a contrast check script over the token pairs the components use and run it; verify every pair meets 4.5:1 or 3:1 as the appearance spec requires, in both themes.
- [x] 1.3 Add the inline theme bootstrap to `index.html` and a `useTheme` hook (system default, media-query listener, stored choice with try/catch); verify in the browser that a stored dark choice paints dark first, that following the system switches live, and that the toggle works with storage blocked.

## 2. Fonts, logo and name

- [x] 2.1 Add `@fontsource-variable/geist` and `@fontsource-variable/geist-mono` and import them; verify with the network offline that text renders in Geist.
- [x] 2.2 Add `favicon.svg` (small-size loop R, light and dark aware) and `favicon-32.png`, and a `Logo` component; verify the tab icon in the browser on light and dark.
- [x] 2.3 Rename to Rehearse in the interface, `index.html` title, README, PLAN.md and the root `package.json` name; verify with a search that the old name appears nowhere outside archived OpenSpec changes and attempt data.

## 3. Components

- [x] 3.1 Replace `styles.css` with `theme/components.css` (buttons, tabs, panels, rows, notices, dialogs, badges, inputs, focus ring, selection, scrollbars, reduced-motion rules); verify the app builds and every screen renders without missing styles.
- [x] 3.2 Restyle the challenge picker and blocking notices with the logo; verify against the Paper artboards in both themes.
- [x] 3.3 Restyle the top bar (logo, challenge name, score with progress segments, sandbox status, Run tests, Finish or End attempt, theme toggle with its label); verify keyboard focus order and the toggle label in both themes.
- [x] 3.4 Restyle the file tree, editor tabs and task panel to the Paper workspace artboard; verify in both themes at 1440 and 768 px.
- [x] 3.5 Restyle the bottom panel, tests list, protected-file notice and dialogs; verify pass and fail rows carry a word as well as colour.

## 4. Editor and terminal themes

- [x] 4.1 Define Monaco themes `rehearse-light` and `rehearse-dark` from `tokens.ts` and switch them with the app theme; verify that unsaved edits and undo history survive a switch.
- [x] 4.2 Define matching xterm themes with a sixteen-colour palette and apply them on switch; verify that a running command and scrollback survive a switch and that `ls --color` and Jest output are readable in both themes.

## 5. End-to-end checks

- [x] 5.1 Walk the practice-ide scenarios in the browser in both themes (start, edit, save, run tests, terminal, end attempt), switching theme mid-attempt; verify nothing regresses.
- [x] 5.2 Check reduced motion and keyboard-only use across the screens; verify focus is always visible and no animation runs with reduced motion on.
- [x] 5.3 Run `npm test` and `npm run verify-challenges`; verify both pass.

## Workflow follow-up

- Archive this change after review.
- Apply `finish-and-scorecard` next, building the explain step and report with these components.

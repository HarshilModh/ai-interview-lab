---
version: beta
name: Rehearse
description: "A practice tool that reads like a graded paper. Near-black (dark, default) and paper (light) canvases after Linear and CodeRabbit, with the editor, tests and side panels floating on them as rounded panels edged by translucent hairlines, and no brand hue: ink is the main action, active tabs, focus, links and score bars. Teal marks the AI assistant only; pass, fail and warn stay product states; otherwise colour lives in the code (syntax and file glyphs). The code editor sits on plain neutral dark with One Dark syntax. Evidence leads: numbers, rule IDs and measurements are set in Geist Mono; prose and labels in Geist, sentence case. Soft radii (8px controls, 12px panels)."

colors:
  # dark is the primary theme; light values follow in light-*
  canvas: "#08090A"
  surface: "#111214"
  sunken: "#161719"
  band: "#1C1D20"
  hairline: "rgba(255,255,255,0.07)"
  hairline-strong: "rgba(255,255,255,0.11)"
  control-border: "#5E626A"
  ink: "#F7F8F8"
  ink-muted: "#D0D3D8"
  ink-subtle: "#8A8F98"
  accent: "#F7F8F8"
  accent-soft: "#1F2023"
  primary: "#F7F8F8"
  on-primary: "#08090A"
  assist: "#7FB0AE"
  assist-soft: "#142222"
  marker: "#F7F8F8 at 18%"
  editor-surface: "#111214"
  editor-strip: "#0E0F11"
  pass: "#4CC27A"
  fail: "#FF7F7A"
  warn: "#F0B84A"
  light-canvas: "#F4F2EC"
  light-surface: "#FDFCF9"
  light-ink: "#16150F"
  light-accent: "#16150F"
  light-accent-soft: "#E8E5DC"
  light-primary: "#16150F"
  light-on-primary: "#FDFCF9"
  light-assist: "#2F6B69"
  light-marker: "#16150F at 18%"
  light-pass: "#1B7A3E"
  light-fail: "#B8312C"
  light-warn: "#8A6100"

typography:
  display-lg: { fontFamily: Geist, fontSize: 56px, fontWeight: 600, lineHeight: 1.10, letterSpacing: -1.8px }
  display-md: { fontFamily: Geist, fontSize: 40px, fontWeight: 600, lineHeight: 1.15, letterSpacing: -1.0px }
  headline: { fontFamily: Geist, fontSize: 28px, fontWeight: 600, lineHeight: 1.20, letterSpacing: -0.6px }
  card-title: { fontFamily: Geist, fontSize: 22px, fontWeight: 500, lineHeight: 1.25, letterSpacing: -0.4px }
  body: { fontFamily: Geist, fontSize: 16px, fontWeight: 400, lineHeight: 1.50 }
  body-sm: { fontFamily: Geist, fontSize: 14px, fontWeight: 400, lineHeight: 1.50 }
  score: { fontFamily: Geist Mono, fontSize: 64-72px, fontWeight: 600, lineHeight: 0.9, letterSpacing: -0.05em }
  label: { fontFamily: Geist Mono, fontSize: 11px, fontWeight: 500, letterSpacing: 0.08em, textTransform: uppercase }
  mono: { fontFamily: Geist Mono, fontSize: 13px, fontWeight: 400, lineHeight: 1.50 }

rounded: { xs: 3px, sm: 6px, md: 8px, lg: 12px, xl: 16px, pill: 9999px }
spacing: { xxs: 4px, xs: 8px, sm: 12px, md: 16px, lg: 24px, xl: 32px, xxl: 48px, section: 96px }
---

# Rehearse

## Idea

Rehearse's promise is a score that means something, so the interface is built
like a scorecard: the evidence leads and decoration stays out of the way.

- The landing page opens on an example report next to the headline, and shows
  the published rubric (what earns a 4 in each area).
- In the app, the task panel has a Rubric tab with the same rules, worded from
  `server/src/grading/scorecard.ts`. Nothing there is measured live; scores are
  worked out once, at Finish.
- The report puts the bug count in large mono figures, then a ticket strip,
  then each area as four score segments beside its rule and evidence.

## Colour

Surfaces follow Linear and CodeRabbit: a near-black canvas (#08090A) in the
dark theme, paper in the light. Accents were tried and turned down (blue on
slate, then copper, with amber and mauve explored), so the interface has no
brand hue:

- **Ink** (off-white on near-black, near-black on paper) is you and your
  actions: the main button, links, focus rings, the selected file, active
  tabs, ticket IDs, the report's score segments and the brand mark.
- **Teal** (`--assist`) is the AI assistant only: its reply label, chat icon,
  typing dots, token meters, "messages left" counter and on switch.
- A soft ink band (`--marker`) sits behind the few words that carry the point.
- Pass green, fail red and warn amber are product states, never decoration.

Colour otherwise lives in the code. The editor column (code, tabs, tests,
terminal) uses plain neutral dark in the dark theme
(`:root[data-theme="dark"] .center`, mirrored in `editorSurfaces` in
`tokens.ts`). Dark syntax and terminal colours follow One Dark: violet
keywords, gold types, blue functions, green strings, orange numbers; brackets
cycle ink, blue and violet. The editor has 12px top padding, a smooth caret,
slim 8px overlay scrollbars and no overview-ruler border, like VS Code, Zed and
Cursor. File glyphs in the
tree and tabs take the syntax hues by language.

Panels float. The top bar and the file tree sit on the canvas; the editor,
the tests/terminal panel and the task, chat and explain panels are rounded
panels (`--rounded-lg`) on `--surface`, edged by a translucent hairline
(`--hairline`) with a soft `--panel-shadow`, 6px apart. Translucent fills
(`--fill-1` hover, `--fill-2` active, `--fill-3` segmented on) replace hard
boxes for tabs, tree rows, buttons and cards, so they read the same on any
layer. Tabs are pills; panel heads are quiet sentence-case labels. The picker
page has a faint light from above (`--glow`).

The side panel has three tabs: Task, Rubric and (when it is on) Assistant;
the chat is a tab, not a column of its own, and stays mounted on the other
tabs so a reply keeps streaming (its tab shows a dot meanwhile). The picker
page is a wide page with a sandbox status pill, a hero, the challenges beside
the assistant choice, and "How a round works" as four steps with small
product drawings. The landing page adds a lit hero (glow over a faint grid),
an eyebrow pill, a stats band, a strip of the tools it is built on, a
workspace bento grid with small product drawings, numbered section labels
with lit dividers, a questions section, and a closing call to action.

The assistant chat follows Cursor and Linear: a two-row settings strip (what
it sees and the model, then the token and context meters), your prompts as
right-aligned bubbles, replies as open text under a small teal mark, the files
it read as a compact step list, and one composer box that holds the input, the
attach toggle and the Send button.

## Type

Geist for interface and display text, 600 with negative tracking for display.
Geist Mono for every number, ID, measurement and score. Panel heads, message
labels and report section titles are Geist 12.5px, weight 500, sentence case.
Mono is never decoration on prose.

## Shapes

Buttons, inputs and tabs 8px, tree rows and tags 6px, cards and panels 12px,
floating cards (challenge, assistant pick) 16px, pills only for status. Score segments are short square-ended bars (`--rounded-xs`). Dashed
hairlines separate a card's label row from its content.

## Accessibility

WCAG AA in both themes; `web/src/theme/tokens.test.ts` checks every text pair
and fails the build when one drops below 4.5:1 (3:1 for non-text). All motion
goes through `--shift`, which reduced motion sets to 0.

## Sources

Reference components searched on 21st.dev (score bars, radar score card,
product-mockup hero) informed the score segments and the report-led hero; no
21st code is used. Colour values live in `web/src/theme/tokens.css` and are
mirrored in `web/src/theme/tokens.ts` and the first lines of `site/styles.css`.

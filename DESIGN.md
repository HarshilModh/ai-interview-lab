---
version: beta
name: Rehearse
description: "A practice tool that reads like a graded paper. Near-black (dark, default) and pure white (light) canvases after Linear and CodeRabbit, with the editor, tests and side panels floating on them as rounded panels edged by translucent hairlines, and no brand hue: ink is the main action, active tabs, focus, links and score bars. Teal marks the AI assistant only; pass, fail and warn stay product states; otherwise colour lives in the code (syntax and file glyphs). The code editor sits on plain neutral dark with One Dark syntax. Evidence leads: numbers, rule IDs and measurements are set in Geist Mono; prose and labels in Geist, sentence case. Soft radii (8px controls, 12px panels)."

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
  light-canvas: "#FFFFFF"
  light-surface: "#FFFFFF"
  light-ink: "#0B1220"
  light-accent: "#0B1220"
  light-accent-soft: "#F1F4F9"
  light-primary: "#0B1220"
  light-on-primary: "#FFFFFF"
  light-assist: "#2F6B69"
  light-marker: "#0B1220 at 18%"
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

- The landing page opens on one wide product window under the headline, shows an
  example report beside its replay, and lists the published rubric (what earns a 4 in each area).
- In the app, the task panel has a Rubric tab with the same rules, worded from
  `server/src/grading/scorecard.ts`. Nothing there is measured live; scores are
  worked out once, at Finish.
- The report puts the bug count in large mono figures, then a ticket strip,
  then each area as four score segments beside its rule and evidence.

## Mark

An R whose bowl is one full loop. The line runs along the flat top, goes round
once and leaves to the top right: do the run again, come out better. Orange is
`--brand-rehearse` (#FF5630 dark, #E8421C light), which is for the logo only,
never for buttons, links or states.

- **Dark theme:** stem and leg in `--ink`, the whole line and arrowhead in orange.
- **Light theme:** a solid `--ink` R with only the arrowhead in orange. More orange
  than that splits the letter on white and fights the blue painting.
- **22px and under:** the thin gap where the line passes over itself is left out.
- **App icon and favicon:** the dark version on a near-black tile, with the stem
  and leg running off the bottom edge.

`Logo.tsx`, `site/index.html` and both `favicon.svg` files share the same paths;
the theme switch is CSS (`.logo-letter`, `.logo-line`, `.logo-tip`), kept the same
in `components.css` and `site/styles.css`.

## Colour

Surfaces follow Linear and CodeRabbit: a near-black canvas (#08090A) in the
dark theme, pure white with deep navy ink and cool lines in the light (no grey or cream page). On the
landing page the light theme sets white product windows on a painted sky (`site/sky.webp`, with `--art-2` while it loads,
used only inside `.scene` and `.stage-sky`); it is a picture backdrop, never an interface colour. The
closing panel stays near-black through `.night`; the app, its editor and the picker's step pictures follow
the theme. In the light app the panels float on `--canvas`, a pale sky blue, which also marks the chosen round. Accents were tried and turned down (blue on
slate, then copper, with amber and mauve explored), so the interface has no
brand hue:

- **Ink** (off-white on near-black, near-black on white) is you and your
  actions: the main button, links, focus rings, the selected file, active
  tabs, ticket IDs, the report's score segments and the brand mark.
- **Teal** (`--assist`) is the AI assistant only: its steps, chat icon,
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
page is a wide page with a sandbox status pill, a hero, "How a round works"
as four steps with small product drawings, then the challenges beside the
assistant choice. Its cards are for scanning, not reading: a challenge is a
row with a two-letter mono mark, one line of what it does, stack tags with a
syntax-hue dot, and its seeded bugs as score segments out of the pool; a
round is a radio card whose rules are small icon specs, and only the chosen
round shows its sentence; the assistant's limits are a can / cannot list. The
hero is one row (heading left, its sentence right) with no eyebrow. On tall
desktop windows the challenge list stays in view while the round and
assistant are set up, and each Start button stays quiet until its card is
hovered or focused (solid on touch screens), so one main action shows at a
time. The assistant's billing and disclosure lines sit as a footnote under a
dashed hairline. Provider choices carry the real Gemini and Claude logos in
their own colours (`--brand-*`), the only place those colours appear.
The landing page follows Linear most closely: compact type (46px headline, 36px
section headings, 13 to 16px text, display weight 510 instead of 600), a
two-tone headline whose second sentence is muted, a plain hero background (no glow, no grid lines), and hairlines instead of boxes. Each section is a heading on the left, its sentence on the right and one
full-width product picture below (`.scene`), followed by ruled notes. Questions are
ruled rows, and each section opens with a full-width hairline and a small mono
label. Depth comes from light and layering, never from size or a hue: raised
surfaces are lit from above (`--lit`, dark theme only) with `--shadow-win`, the
hero window has a second sheet behind it and the assistant window floats over its corner, the product window stays pinned while five
steps of a round scroll past it and drive its clock (`.round-pin`,
`.round-steps`), workspace crops fade off their lower edge, and the
four scoring steps are isometric line drawings (`.iso`). Teal marks the
assistant window.

The assistant chat follows Cursor and Linear, and gives the height to the
conversation: your prompts are right-aligned bubbles, replies are open text with
headings, lists, tables and code, and what the assistant looked at folds into one
line. One composer box holds what it sees (as chips), the input, the model menu
and the Send button, with the token and context meters on one line below. Only a
round where the assistant may be wrong keeps a band above the conversation.

## Type

Geist for interface and display text, 600 with negative tracking for display.
Geist Mono for every number, ID, measurement and score. Panel heads, message
labels and report section titles are Geist 12.5px, weight 500, sentence case.
Mono is never decoration on prose.

## App finish

`web/src/theme/finish.css` loads last and carries the landing page's finish into
the app: panels lit along the top edge (`--lit`) with a fine edge
(`--shadow-win`); lists as one panel of hairline-ruled rows, not a stack of
boxes; open columns split by hairlines; thin score segments; a breadcrumb over
the code; folder icons and a file search in the tree.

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

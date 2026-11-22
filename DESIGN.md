---
version: beta
name: Rehearse Scorecard
description: "A practice tool that reads like a graded paper. Warm graphite (dark, default) and paper (light) surfaces, hairline borders, and no brand hue: the main action, the score bars and the brand mark are solid ink, so pass green and fail red are the only colours that carry meaning. Evidence leads: numbers, rule IDs and measurements are set in Geist Mono; prose in Geist. Squarer radii than a consumer app, like a printed form."

colors:
  # dark is the primary theme; light values follow in light-*
  canvas: "#0C0D0B"
  surface: "#141512"
  sunken: "#191A17"
  band: "#1F201C"
  hairline: "#2A2B26"
  hairline-soft: "#1F201C"
  hairline-strong: "#3A3B35"
  control-border: "#6E7066"
  ink: "#F3F2EC"
  ink-muted: "#CFCDC2"
  ink-subtle: "#9A998E"
  primary: "#F3F2EC"
  on-primary: "#0C0D0B"
  primary-strong: "#D9D8CF"
  accent-soft: "#262722"
  pass: "#4CC27A"
  pass-soft: "#13241A"
  fail: "#FF7F7A"
  fail-soft: "#2E1A18"
  warn: "#FF9F5A"
  warn-soft: "#2E1F14"
  light-canvas: "#F4F2EC"
  light-surface: "#FDFCF9"
  light-sunken: "#F0EEE7"
  light-hairline: "#E2DED3"
  light-ink: "#16150F"
  light-ink-muted: "#3D3B33"
  light-ink-subtle: "#66635A"
  light-primary: "#16150F"
  light-on-primary: "#FDFCF9"
  light-pass: "#1B7A3E"
  light-fail: "#B8312C"
  light-warn: "#A04800"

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

rounded: { xs: 3px, sm: 5px, md: 6px, lg: 10px, xl: 14px, pill: 9999px }
spacing: { xxs: 4px, xs: 8px, sm: 12px, md: 16px, lg: 24px, xl: 32px, xxl: 48px, section: 96px }
---

# Rehearse Scorecard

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

No brand hue. Ink (off-white on graphite, near-black on paper) is the primary
action, the score segments, active tabs, links and the brand mark. Pass green,
fail red and warn orange are product states only, so they are the colour on
any screen. A soft ink band (`--marker`) highlights the few words that carry
the point, like a pencil underline.

Depth comes from the surface ladder (canvas, surface, sunken, band) and
hairlines. Shadows are only for floating layers (dialogs).

## Type

Geist for interface and display text, 600 with negative tracking for display.
Geist Mono for every number, ID, measurement, rule label and section label
(11px uppercase, wide tracking). Mono is never decoration on prose.

## Shapes

Buttons and inputs 6px, cards 10px, product panels 14px, pills only for
status. Score segments are short square-ended bars (`--rounded-xs`). Dashed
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

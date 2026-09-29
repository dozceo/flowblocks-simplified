# Visual system

Adapt to the project's existing tokens. Every number below is a default to fall back on, not something to impose. If a working token system exists, extend it. Never hardcode new hex values into component code. Add a token instead.

## Foundation
Prefer: deep neutral blacks, warm or neutral whites, soft grays, subtle semantic color, hairline borders, restrained shadows, generous whitespace where storytelling needs it, compact density where productivity needs it, strong typography, intentional alignment, one clear focal point per view, a limited set of accents.

## Typography
Typography carries most of the perceived quality.

- Use system fonts or the project's existing fonts. Don't add a webfont just for taste.
- Use fluid sizing with `clamp()` on marketing surfaces. Workspaces use fixed, compact UI sizes.
- Keep line length around 45–75ch for prose, and `text-wrap: balance` on headings, `text-wrap: pretty` on short paragraphs.
- Use `font-variant-numeric: tabular-nums` for counters, timers, tables, and version numbers.

| Role | Guide (desktop) | Notes |
|---|---|---|
| Display | 48–88px | Marketing only. Tight tracking (−0.02 to −0.04em), line-height 1.02–1.1 |
| H1 | 40–72px | Marketing. Workspace page titles are ~20–28px |
| H2 | 30–56px | |
| H3 | 22–32px | |
| Body L | 18–24px | Marketing lead copy |
| Body | 15–18px | |
| UI | 13–16px | Workspace controls, labels |
| Meta | 11–13px | Timestamps, badges, secondary info |

Limit the hierarchy to about 4 sizes and 2–3 weights per screen. Hierarchy comes from size, weight, **and** color (label → secondary → tertiary). Size alone isn't enough.

## Text safety (critical)
**No text may be cut.** Check:
- ascenders and descenders (g, y, p, Å, É) in large display type and inside reveal masks
- wrapped headlines, buttons, tabs, chips, tooltips, dialogs
- mobile, browser zoom at 125% and 150%, long project/node names, and roughly 30% localization growth

**Avoid:** fixed `height` on text containers, `overflow:hidden` without `text-overflow` and a tooltip/title, `line-height < 1.1` on multi-line text, mask reveals whose box is tighter than the glyph box, and assuming text fits on one line.

**Use:** `min-height` not `height`, `overflow-wrap: anywhere` for user content and URLs, `min-width: 0` on flex/grid children, deliberate `flex-shrink`, `clamp()`, and a responsive `max-width`. When you truncate intentionally, add `text-overflow: ellipsis` plus the full text in `title` or a tooltip. For reveal masks, pad the mask box (`padding-block: .12em; margin-block: -.12em`).

## Spacing
Normalize to one scale (the existing tokens if they exist): **4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64 · 80 · 96 · 128**.
Hunt for accumulated one-offs (13, 19, 27, 37px) and snap them. Related things sit closer together than unrelated things (proximity drives grouping). Keep padding inside a component smaller than the gap between components.

## Radius
Use a small, controlled scale, for example **6 · 10 · 14 · 20 · full**. Workspaces use the smaller end and marketing surfaces the larger end. Nested radii follow `inner = outer − padding`. No per-component random radii.

## Borders
Borders communicate **structure, separation, focus, selection**, not decoration. If every card has a border, hierarchy disappears. Prefer hairlines (0.5–1px, low-alpha separator token). Replace borders with spacing or a background shift where that's enough.

## Shadows
Prefer a **hairline border plus a very soft shadow** over big floating shadows. Heavy shadows are for true overlays only (popovers, menus, dialogs). Use one elevation scale, e.g. `rest · hover · pop · modal`.

## Cards
Cards are not the default container. Before creating one, ask: *does this information need independent grouping?* If not, use spacing, alignment, a rule, a background shift, or typography instead.

## Color
- Semantic roles are used consistently: **success, warning, danger, info, neutral**. Don't assign random colors to unrelated concepts for variety.
- Color is never the only carrier of status. Pair it with an icon, text, or shape.
- Contrast: WCAG AA (4.5:1 body, 3:1 large text and UI boundaries/focus indicators).
- If dark mode exists, every token needs a dark value, and you must check both themes.

## Icons
One icon system. Consistent stroke weight, size (usually 16/20px in workspaces), padding, and optical centering. Don't mix Unicode glyphs, emoji, and multiple icon libraries. An icon without an obvious meaning gets a tooltip and an `aria-label`.

## Buttons
| Level | Use | Treatment |
|---|---|---|
| Primary | The single most important action in the view | Filled accent |
| Secondary | Normal actions | Neutral fill or outline |
| Tertiary | Low priority | Text/ghost |
| Quiet/Icon | Frequent utility actions | Icon, transparent until hover |
| Danger | Destructive only | Red, and guarded by confirm or undo |

Never show five visually equal buttons side by side. At most one primary per region. Keep heights consistent within a row (e.g. 28/32px workspace, 44px+ marketing CTA and touch).

## Interactive states
Every interactive element has **default, hover, active/pressed, focus-visible, disabled**, plus **loading, success, error** where applicable. No control should feel dead. Disabled controls explain why (tooltip) when the reason isn't obvious.

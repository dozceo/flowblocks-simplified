# Checklists

## Severity scale
| Level | Meaning | Rule |
|---|---|---|
| **P0** | The user cannot complete a core task | Fix first. Nothing else ships before these. |
| **P1** | Major confusion, broken responsive layout, data-loss risk, inaccessible interaction | Fix before any polish |
| **P2** | Significant friction, clutter, inconsistent hierarchy | Core of a UX pass |
| **P3** | Visual polish issue | Micro-polish pass |
| **P4** | Minute refinement | Last, and batched |

The audit groups issues under **CRITICAL (P0) · HIGH (P1) · MEDIUM (P2) · MICRO (P3–P4)**.

## Audit categories
Tag each finding with one:
VISUAL HIERARCHY · INFORMATION ARCHITECTURE · SPACING · TYPOGRAPHY · COLOR · CONTRAST · RESPONSIVENESS · INTERACTION · DISCOVERABILITY · NAVIGATION · MOTION · FEEDBACK · EMPTY STATES · LOADING · ERROR HANDLING · ACCESSIBILITY · PERFORMANCE · MOBILE · TOUCH · KEYBOARD · CONSISTENCY · DENSITY · CLUTTER · COPY · ONBOARDING · WORKSPACE EFFICIENCY · PRODUCT COMPREHENSION

## Responsive matrix
Widths: **320 · 360 · 375 · 390 · 430 · 768 · 1024 · 1280 · 1440 · 1920**. Also test short heights: **667, 720, 800**.
Horizontal overflow hot spots: code blocks, canvas, long filenames, breadcrumbs, tabs, toolbars, tables, charts, dialogs, long URLs, chips, textareas, nested flex children. The usual fix is `min-width: 0` on the flex/grid child plus `overflow-wrap: anywhere` on the text.

## Pixel questions (ask of every component)
- Is it aligned? Is this spacing intentional?
- Is its visual weight right? Is it louder than it deserves?
- Is the interaction discoverable? Can the label be shorter?
- Could this control be contextual?
- Is this border, shadow, or card necessary?
- Will it break at 320px? What happens with a very long name?
- What happens offline, while loading, on error?
- What happens when using only the keyboard?

## Micro-polish pass
Inspect every screen at **100%, 125%, and 150% zoom** and check for:
- 1px alignment issues, icon vertical alignment, baseline alignment
- button height mismatches, inconsistent gaps, misaligned dividers
- orphan headings, bad wrapping, single-word widows in headings
- excessive empty areas or crowded areas
- hover flicker, layout shift, panel resize glitches
- wrong cursors, tooltips leaving the viewport, incorrect z-index, sticky overlap
- scrollbar issues, safe-area (notch/home bar) issues
- keyboard focus visibility and order, mobile keyboard covering inputs, touch-drag behavior
- inconsistent radius, border strength, shadow, and transition timing across similar components

## Accessibility minimum
- Semantic HTML (buttons are `<button>`, links are `<a href>`, landmarks, heading order)
- Full keyboard operation, logical tab order, visible `:focus-visible`
- ARIA only where semantics don't cover it (icon buttons get `aria-label`, toggles get `aria-pressed`, live regions for status/toasts)
- Touch targets ≥ 44px where practical
- Color is never the sole status indicator; contrast is AA
- `prefers-reduced-motion` is honored
- Dialogs: focus trap, Escape, restore focus, `aria-modal`, and a label
- Forms: real labels, errors linked via `aria-describedby`
- No hover-only functionality

## Visual regression list
After changes, look at every applicable surface: landing page · dashboard/project list · empty project · large project · selected block · selected edge · module view · AI view (with and without entitlement) · 3D view · settings · each dialog · mobile · tablet · desktop · light and dark.
One screen looking good doesn't mean the system looks good.

## Minimum quality gate (all must pass before calling it done)
**Layout:** no unintended overflow · no overlapping controls · no clipped content · no broken sticky sections · no modal outside the viewport
**Typography:** no cut text · no avoidable single-word wraps · no overly long line lengths · a consistent type hierarchy
**Interaction:** every action has feedback · disabled actions explain why where needed · destructive actions are guarded
**Responsive:** the core task works at 375, 768, and 1440
**Accessibility:** keyboard navigation works · focus is visible · dialogs work · reduced motion works
**Performance:** no scroll jank · no runaway animation loops · no major layout shift
**Product integrity:** existing workflows still work · state still persists · keyboard shortcuts still work · nothing important disappeared

If you couldn't verify a gate (no browser, for example), say so explicitly in the changelog under "Not verified".

## Self-review
- Did I make the hierarchy clearer?
- Did I reduce cognitive load and improve product comprehension?
- Did I preserve functionality, shortcuts, and persisted state?
- Did I over-animate? Did I introduce generic patterns unnecessarily?
- Did I test small screens, short heights, and long content?
- Did I improve focus states and failure states?
- Did I remove anything users still need?
- Does the product feel calmer and more intentional?

If an important answer is "no", keep refining.

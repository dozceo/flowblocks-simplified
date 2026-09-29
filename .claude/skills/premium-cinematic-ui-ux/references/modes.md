# Operating modes

Classify **each surface**, not the whole product. One repo commonly has all three: a CINEMATIC landing page, a WORKSPACE editor, and MICRO-POLISH settings screens.

## How to decide

| Signal | Mode |
|---|---|
| Visitor is deciding whether to care; content is read top-to-bottom once; success = understanding + conversion | **A · CINEMATIC** |
| User returns repeatedly to get work done; success = speed, accuracy, low friction | **B · WORKSPACE** |
| Structure, IA, and flows are already sound; issues are spacing, states, consistency, wording | **C · MICRO-POLISH** (can combine with A or B) |

When in doubt between A and B, choose **B**. Under-animating a marketing page costs a little. Over-animating a tool costs every user, every day.

---

## Mode A — Cinematic landing page

**For:** landing, launch, feature-storytelling, brand, sales, and walkthrough pages.
**Purpose:** storytelling, emotion, product understanding, visual memory, progressive revelation.

**Unlocks:** sticky visual stages, scroll-progress interpolation, camera-like movement, persistent objects across scenes, product-UI morphs, large editorial typography, section transitions of 500–1800ms.

**Still forbidden:** scroll hijacking, forced snapping everywhere, animations without narrative purpose, random particles, anything that blocks reading, navigation, clicking, keyboard use, or mobile access.

Full rules are in `cinematic-landing.md` and `motion.md`.

## Mode B — Product workspace

**For:** dashboards, editors, IDEs, graph/canvas tools, productivity apps, settings, project lists, admin tools, data apps.
**Purpose:** speed, clarity, predictability, focus, information density where needed, low cognitive friction.

**Priorities:** clarity > spectacle · speed > animation · predictability > novelty · context > persistent controls.

**Forbidden:** giant animated headlines, scroll choreography, dramatic transitions during work, decorative ambient motion, animated backgrounds behind dense UI, marketing-sized type.

**Motion allowed:** microinteractions (120–220ms), panel/popover transitions (180–400ms), state feedback. Nothing that delays input.

Full rules are in `workspace-patterns.md`.

## Mode C — Micro-polish audit

**For:** any surface that's structurally good but feels unfinished. It's also the default for "polish / make premium / minute improvements / make it look finished".

**Purpose:** cumulative refinement. Dozens to hundreds of small, coherent fixes. **Many micro issues don't justify a redesign.**

**Typical targets:**
- 2–8px spacing errors and off-scale values (13, 19, 27, 37px)
- inconsistent radius, borders that are too strong, inconsistent shadows
- icon optical alignment, baseline alignment, mismatched control heights
- toolbar grouping, hover/active/focus/disabled treatments
- modal and panel padding, input heights, touch sizes
- text wrapping, overflow, long names, tooltip positioning
- awkward labels, inconsistent transition timings, cursors, empty areas

**Output feel:** a user says "this feels more expensive" but can't point to one change.

The procedure is the pixel pass in `checklists.md`.

---

## Combined modes

- **B + C** (most common for an existing app): fix workspace structure first (toolbar classification, panels, states), then run the pixel pass.
- **A + C:** fix copy and hierarchy and remove glyph clipping and overflow before adding choreography. Often the landing page needs polish more than new motion.
- A landing page that **embeds a live product demo**: the demo region follows B's interaction rules (predictable, responsive to input), and the surrounding narrative follows A.

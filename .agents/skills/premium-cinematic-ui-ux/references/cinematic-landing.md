# Cinematic landing pages

A premium landing page is calm, deliberate, cinematic, spacious, coherent, and technically sophisticated, **not flashy**. A visitor who skims the copy should still understand what the product does from the visual sequence.

## Story before sections
Don't just stack sections. Build one continuous narrative:

```
INTRODUCTION → PROBLEM → ESCALATION → TRANSFORMATION → PRODUCT REVEAL → CAPABILITY → PROOF → CTA
```

**Every section answers one clear question**: What problem exists? Why is it hard? What changes with this product? How does it work? Why is it different? What can I do with it? What happens next? A section that exists only because "every SaaS page has one" gets cut or merged.

## Visual continuity
Objects persist across scenes and transform instead of being replaced. For example:

> scattered objects → they begin connecting → they become a system → one block is selected → the camera approaches → the block opens into a module → AI proposes changes → a version comparison appears → the final system resolves

Implementation pattern: a tall `section` (height = scene length) containing a `position: sticky; top: 0; height: 100dvh` stage. Scene progress `p = clamp((scrollY − sectionTop) / (sectionHeight − viewportHeight), 0, 1)` drives every property through pure mapping functions, so reverse scrolling works automatically. Use one shared rAF loop for all scenes, and `IntersectionObserver` to activate only the scenes near the viewport.

## Show before naming
Demonstrate a complex concept visually **before** naming it. The technical term becomes a secondary label afterward.

| Instead of | Lead with | Then label |
|---|---|---|
| "Blast Radius Analysis" | "See everything this change could affect." (dependencies light up) | Blast radius |
| "Scoped Context" | "Give AI only the part of the system it needs." | Scoped context |
| "Hierarchical decomposition" | "Break a big block into smaller pieces." | Nested modules |
| "Structural diff analysis" | "See what changed." | Version diff |

This keeps a sophisticated product approachable without dumbing it down.

## One coherent example
Use **one example system** across the whole walkthrough so visitors build familiarity. Don't switch domains between sections. Prefer broadly understandable components: Web App, API, Authentication, Project Service, Database, Job Queue, Worker, AI Service, Storage, Notifications. Use domain-specific terms only if that domain is the actual audience.

## Copy
Shorter text, larger type, more visual demonstration. Use plain verbs over jargon. Headlines should be a short line or two with `text-wrap: balance`.

## Cinematic upgrade mode
When asked to make an existing landing page cinematic:
- Preserve its content structure unless it's structurally broken.
- Convert ordinary stacked sections into the continuous narrative above.
- Use sticky stages, persistent objects, camera-like transitions, product-UI morphs, progressive revelation, large editorial type, visual proof, scroll-controlled transformations, and **quiet periods between high-motion scenes**.
- **Don't** just add animation to every existing object.

## Proof must be real
No fake testimonials, fake logos, fake metrics, or decorative charts. If there's no real proof yet, show the product working (a live embed, real exports, real diagrams) instead.

## Responsive and fallback
- Mobile gets recomposed scenes, not shrunk desktop scenes. Shorten sticky lengths, stack stage and copy, and reduce parallax. Test short-height viewports (e.g. 375×667, 1280×720) so sticky stages don't clip their content.
- Reduced motion: each scene renders its composed end state. The page reads as a clean editorial sequence.
- No JS/WebGL: content and CTAs are still present and readable.

## Final checks
- Does a skim of just the visuals tell the story?
- Is there exactly one primary motion per moment?
- Does scrolling backward reverse cleanly?
- Is every CTA reachable and keyboard-operable at every scroll position?
- Are there any clipped descenders in the display type or reveal masks?

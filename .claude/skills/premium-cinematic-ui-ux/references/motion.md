# Motion

Motion should feel **precise, smooth, calm, physical**. Avoid bouncy cartoon springs, overly elastic easing, constant floating, and animating every element.

## Timing
| Kind | Duration | Typical easing |
|---|---|---|
| Microinteraction (hover, press, toggle) | 120–220ms | ease-out |
| UI transition (tab, popover, tooltip) | 180–350ms | ease-out / standard |
| Panel / drawer / sheet | 220–400ms | ease-out enter, ease-in exit (exit ~20% faster) |
| Section transition (marketing) | 500–1000ms | expo/quint out |
| Cinematic transformation (scroll-scrubbed) | 700–1800ms equivalent | linear against scroll progress, eased per property |

Reuse the project's duration/easing tokens and add missing ones as tokens. Exits are faster than entrances. Anything the user is waiting on should never exceed ~400ms in a workspace.

## Hierarchy
- **Primary:** the one main transformation. Usually only one commands attention at a time.
- **Secondary:** supporting UI that follows the primary (labels, captions, related highlights).
- **Ambient:** barely noticeable environmental motion. Marketing only. **Never behind dense workspace UI.**

## Text reveals
Use opacity, a small `translateY` (8–24px), a small blur (≤ 6px), or slight tracking change. Large headings may reveal line by line. Avoid character-by-character gimmicks unless genuinely justified. **Never crop glyphs.** Reveal masks need vertical padding (see visual-system.md → Text safety).

## Scroll-driven motion (marketing only)
Use sticky stages, scroll-progress interpolation, camera movement, scale, translation, opacity, blur, depth, restrained parallax, object transformation, graph morphing, and controlled color transitions.

Rules:
- **The user stays in control.** No scroll hijacking, no wheel interception, no forced snapping everywhere.
- **Reversible.** Scrolling back must restore the previous visual state exactly. Derive state from progress (a pure function of `p ∈ [0,1]`). Don't use one-shot "has played" flags for scrubbed scenes.
- No teleporting (discontinuous jumps), no unnecessary spinning.
- Use quiet periods between high-motion scenes.
- Scroll handlers are passive and do work in one `requestAnimationFrame` per frame. Read layout once, then write. Use `IntersectionObserver` to activate only scenes near the viewport.

## Performance
- Animate only `transform` and `opacity`, with `filter` sparingly and in small areas. Never animate `width/height/top/left/box-shadow` on large sets.
- No layout thrashing (interleaved reads and writes), no constant expensive scroll handlers, no huge blur filters, no unbounded particles, no hundreds of simultaneously animated DOM nodes.
- `will-change` only while animating, then remove it.
- Lazy-load heavy libraries (Three.js, animation libs) on first need.

## Three.js / WebGL
- Reuse geometry and materials, and use instancing for repeated meshes.
- Call `dispose()` on geometries, materials, textures, and render targets when tearing down.
- Cap device pixel ratio (`Math.min(devicePixelRatio, 2)`, lower on mobile).
- Pause the render loop when the canvas is offscreen or the tab is hidden (IntersectionObserver + `visibilitychange`). Render on demand when the scene is static.
- Resize with `ResizeObserver`, and handle mobile orientation changes.
- Provide a fallback if WebGL context creation fails or the context is lost. The 2D experience must never depend on WebGL.
- Run one render loop per scene, not one per component.

## Reduced motion
Respect `prefers-reduced-motion: reduce`:
- **Landing:** replace scrubbed interpolation with stable, fully-composed scene states (show the end state of each scene, and keep crossfades ≤ 200ms or remove them).
- **Workspace:** disable decorative movement. Keep instant state changes and essential feedback (e.g. opacity-only).
- The product must remain fully usable and the story fully readable.

## Accessible cinematic design
Cinematic elements must never block reading, navigation, clicking, scrolling, keyboard operation, or mobile access. The page must still make sense with animation disabled. Don't put content only inside a scrubbed animation state that some users never reach.

# FlowBlocks-specific notes

Load this when the repo is FlowBlocks. Re-verify line numbers and file locations before relying on them, because the file moves fast.

## Surfaces and their modes
| Surface | File(s) | Mode |
|---|---|---|
| Marketing landing | `landingpage.html` (also copied under `public/legacy/`) | CINEMATIC + MICRO-POLISH |
| Editor workspace (toolbar, sidebar, canvas, inspector, AI dock, dialogs, palette) | `flowblocks.html` (the live copy is served from `public/legacy/flowblocks.html` via `LegacyFrame`) | WORKSPACE + MICRO-POLISH |
| 3D depth view | `View3D` inside `flowblocks.html` | WORKSPACE (a spatial tool, not a showpiece) |
| React shell: login, dashboard, payment, editor wrapper, admin | `src/pages/*`, `src/components/*`, `src/styles/shell.css` | WORKSPACE / MICRO-POLISH |

**Two copies exist.** `flowblocks.html` at the root and `public/legacy/flowblocks.html` have diverged, and so have the landing page copies. Before editing, work out which one is actually served (check `LegacyFrame.jsx` and the router) and ask the user if it's ambiguous. Never "fix" the stale copy.

## Hard constraints (from the project CLAUDE.md)
- **Single file.** Don't split `flowblocks.html` into modules or add a build step.
- **Pure core.** `FB.*` algorithmic functions stay DOM-free, so UI work never touches them.
- **GraphIR is the source of truth.** UI changes must preserve rich node properties (`type`, `status`, `notes`, `tags`, `owner`) and never make Mermaid text authoritative.
- **2D never depends on 3D.** Three.js and Anime.js load lazily on the first entry into 3D. Don't import them eagerly for UI flourish.
- **Tokens only.** Use `--window --canvas --surface --surface-2 --fill* --label* --sep* --accent* --green/red/orange/indigo/yellow/teal(-soft)`, radii `--r-xs..--r-xl` (6/8/10/14/18), timing `--t-fast/--t-med/--t-slow` (120/220/380ms), easing `--ease`. `--spring` exists but is overshooting, so reserve it for tiny confirmations only. Don't hardcode hex in component CSS or JS; add a token (with a dark value) instead.
- Dark mode is implemented twice: `@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` and `:root[data-theme="dark"]`. Every new token needs a value in **both**.
- Canvas typography has its own token set (`--canvas-*`). Use it for node, edge, and frame text rather than the UI sizes.
- Logging never throws (`FB.log`), and feedback goes through `Toast.show(msg, 'ok'|'warn'|'error')`.

## Existing audit
`UI-AUDIT.md` (repo root) already inventories and classifies the toolbar, panels, dialogs, and settings. Read it first and extend it into `UI-UX-AUDIT.md` rather than re-deriving it. Its load-bearing finding: the React shell ↔ iframe `postMessage` bridge (AI entitlement `config`, cloud `saveStatus`) has historically lacked an iframe-side listener. Check whether that's still true. If it is, it's a P0 above any visual work, because the AI gate and cloud save status would be invisible.

## Workspace specifics to protect
- Keyboard shortcuts (the `boot()` key handlers, the help dialog, and command-palette entries). Every one must still work after a toolbar change. Many toolbar actions are **duplicated** in the palette, so the palette is the safe landing spot for ADVANCED controls.
- `#save-state` (`aria-live="polite"`) is the local save indicator. Keep a single restrained status and don't add Save/Sync buttons.
- Selection, viewport, active module, and 3D state. Preserve them across mode switches.
- AI Plan mode already produces diff proposals. Keep them previewable with Apply/Reject, following the ghost/highlight/dashed conventions.
- Existing responsive breakpoints are 1180px (labels hide, panels narrow), 900px, and 720px. Extend these rather than adding a parallel set.

## Landing page specifics
- Already built as sticky scenes: `section.scene` with `--len` controlling scroll length, `.sticky` stages, a shared rAF `kick()` on passive scroll, and `IntersectionObserver` gating the hero loop. Extend this system; don't add a second scroll engine.
- It already uses one coherent example system and "show before naming" moves (move-1 … move-6). Keep the single example consistent across all scenes.
- There's no dark-mode media query (dark sections are styled explicitly). `prefers-reduced-motion` is handled in a few places, so verify that every scene has a composed static state.
- Hardcoded inline `--c:#…` colors exist in demo markup. Map them to semantic tokens during polish.
- Check the short-height rule (`@media (max-height: 540px)`) and 375×667 so sticky stages don't clip.

## Validation
- Run the project `verify` skill (syntax, UTF-8 integrity, structure) after editing `flowblocks.html`, or the syntax check command from CLAUDE.md.
- Run `npm test` for the React shell / rules tests if you touched `src/`.
- Serve with `python -m http.server 8000` or `npx serve .` and run `scripts/qa-probe.js` in the console at 375, 768, and 1440.

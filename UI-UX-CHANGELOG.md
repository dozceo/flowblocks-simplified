# UI/UX Changelog — In-between states

_Date: 2026-09-27 · Branch: migration/react-v1 · Audit: UI-UX-AUDIT.md_

## Major improvements
- **Seamless editor handoff (H1).** The legacy bridge sends a new `opened` message two frames after `Home.openExternal` applies the viewport. `LegacyFrame` keeps the launch screen up until then and crossfades out over the block stagger. Fallbacks: 1.2s after `ready` (older builds) and 8s after iframe load (boot failure, so the editor's own error toast shows). See `src/components/LegacyFrame.jsx` and `public/legacy/flowblocks.html` in `Bridge.init()`.
- **One continuous launch (M1, M3).** `LaunchScreen` shows the FlowBlocks mark on an app-icon tile: the connector draws in and the green block arrives, on a 2.4s loop. Every instance shares the page clock, so auth → project → editor reads as one animation. `index.html` paints a pixel-matched static splash before JS loads, and `LaunchScreen` takes it over without a second fade.
- **No loader flash on fast loads.** The launch screen appears only after 180ms, and a loader that replaces another within 150ms continues instantly.
- **Theme before first paint.** An inline script applies `fb.settings.theme`, and `theme-color` is set per scheme.

## Micro improvements
- `Spinner`: an Apple 8-spoke activity indicator (inherits `color`); `LoadingRow` for inline waits.
- `Button loading`: spinner, `aria-busy`, disabled state. Busy buttons stay at 0.82 opacity instead of the 0.45 disabled look.
- Dashboard skeleton cards match `.proj-card` geometry exactly; real cards then rise in with a stagger capped at 8.
- `StatePage` gives every dead end (not found, unavailable, unauthorized, crashed, unreadable project) a centered card with an icon and a way forward.
- The success checkmark draws in after a small spring pop, and the warning icon settles in.
- After 10s the launch screen adds a slow-connection hint in reserved space, so the tile doesn't shift.

## Motion improvements (reduced-motion behavior in brackets)
- Launch fade in 380ms and out 220ms [instant; 120ms opacity-only exit]
- Mark loop [static, fully composed mark]
- Route fade between shell pages, 260ms and opacity only, skipped on first load and on iframe routes [none]
- Modal backdrop fade + sheet rise, matching the editor's `sheetUp` [none]
- Sync alert and notices rise/fade in [none]
- Spinner [kept as essential feedback, slowed to 1.6s]
- Skeleton pulse [static]

## Components modified
| Component | File | Change |
|---|---|---|
| LaunchScreen (new) | `src/components/ui/LaunchScreen.jsx` | Launch overlay |
| Spinner, LoadingRow (new) | `src/components/ui/Spinner.jsx` | Activity indicator |
| StatePage (new) | `src/components/ui/StatePage.jsx` | Dead-end page |
| motion.css (new) | `src/styles/motion.css` | All in-between motion + reduced motion |
| Tokens | `src/styles/tokens.css` | `--ease-out`, `--ease-in`, `--spring`, `--mark-period` |
| Logo | `src/components/ui/Logo.jsx` | `animated` prop; `pathLength` on connector (renders identically) |
| Button | `src/components/ui/Button.jsx` | `loading` prop |
| RouteStage | `src/app/App.jsx` | Page fade |
| Guards / pages / GitHub cards | various | Use the primitives above |

## Features intentionally preserved
- All existing status copy (billing, sync, conflict) is unchanged; loaders just carry it.
- The postMessage protocol is additive only. Standalone `flowblocks.html` never sends or needs `opened`.
- Focus return for modals, one-time Mermaid import, and conflict handling are untouched.
- The legacy editor's internal motion is untouched.

## Remaining issues
| Audit id | Why not done | Next step |
|---|---|---|
| — | Modal exit animations | Add deferred unmount to `UpgradeSheet` and the modals |
| — | Root `flowblocks.html` doesn't have the `opened` line (only the served `public/legacy` copy was edited, per the two-copies rule) | Sync when the copies are reconciled |

## Regression tests performed
| Check | How | Result |
|---|---|---|
| Build | `npx vite build` | pass (chunk-size warning was already there) |
| Legacy script syntax | `node --check` on the extracted `<script>` | pass |
| Client tests | `npm run test:client` | pass (0 failures) |
| Boot splash light/dark, JS off | Playwright 1280 | renders, no overflow |
| LaunchScreen light, dark + hint at 375 | Playwright via a temporary harness (removed) | pass, no overflow |
| Busy buttons, spinner, skeleton, checkmark at 1280 and 375 dark | Playwright | pass |
| Not found / login 375 dark / `/app` redirect | Playwright | pass, no console errors |

## Not verified
- The signed-in editor handoff end to end (it needs Firebase auth in the browser). The user reported it working.
- The real reduced-motion toggle in a browser (rules reviewed in code only).
- 768 / 1920 widths and 125–150% zoom.

# UI/UX Audit — In-between states (loading, handoff, transitions)

_Date: 2026-09-27 · Branch: migration/react-v1 · Scope: React shell (`src/`), `index.html`, embed bridge in `public/legacy/flowblocks.html`_
_Builds on `UI-AUDIT.md` (toolbar/panel inventory). That audit's P0 about the postMessage bridge is resolved: `Bridge.init()` exists._

## 1. Surfaces and modes
| Surface | Files | Mode | Notes |
|---|---|---|---|
| First paint before the bundle | `index.html` | WORKSPACE + MICRO-POLISH | Blank page; light flash for dark-mode users |
| Auth / project / editor boot | `ProtectedRoute`, `EditorPage`, `LegacyFrame` | WORKSPACE | Chain of three separate loaders |
| Dashboard load | `DashboardPage` | WORKSPACE + MICRO-POLISH | Grid replaced by a line of text |
| Inline waits (GitHub, admin, checkout) | `features/github/*`, `AdminPage`, `PaymentPage` | MICRO-POLISH | Plain text |
| Billing processing / success / errors | `PaymentProcessingPage`, `PaymentSuccessPage`, `BillingErrorPage` | MICRO-POLISH | |
| Guards and dead ends | `ProtectedRoute`, `AdminRoute`, `ErrorBoundary`, `NotFoundPage` | MICRO-POLISH | Unstyled `h1`/`p`/`button` |

## 2. Must preserve
- postMessage protocol `ready → config/load → snapshot/dirty/home/ai-request/upgrade-prompt` (additions only, no renames)
- One-time `importMermaid` handoff, and the conflict/sync status strings in `EditorPage`
- Existing status copy on every page (billing wording is legally careful)
- Focus-return behavior of `UpgradeSheet`, `GitHubConnectCard` and `PasteMermaidCard`
- Standalone `flowblocks.html` (no `?external=1`) is unaffected

## 3. Findings
### HIGH (P1)
| # | Area | Category | Problem | Evidence |
|---|---|---|---|---|
| H1 | Editor handoff | STATE / MOTION | Loader hides on iframe `onLoad`, but the project arrives later via `ready → load`, so empty editor chrome flashes | `LegacyFrame.jsx` (old `loaded` flag), `Bridge.init()` |

### MEDIUM (P2)
| # | Area | Category | Problem | Evidence |
|---|---|---|---|---|
| M1 | First paint | VISUAL / THEME | Blank page until JS runs; dark-mode users see light, then dark | `index.html` had no styles |
| M2 | Guards / errors | VISUAL HIERARCHY | Unstyled headings and raw `<button>` on bare pages | `ProtectedRoute`, `ErrorBoundary`, `NotFoundPage`, `AdminRoute` |
| M3 | Loader chain | MOTION | Auth → project → editor showed three unrelated text states | — |

### MICRO (P3–P4)
| # | Area | Category | Problem |
|---|---|---|---|
| m1 | Dashboard | STATE | Text instead of a skeleton, so the grid reflows when data lands |
| m2 | Busy buttons | INTERACTION | Label swap only, no activity indicator or `aria-busy` |
| m3 | Inline waits | STATE | "Loading…" text with no indicator |
| m4 | Processing | VISUAL | CSS border spinner doesn't match the HIG activity indicator |
| m5 | Modals / sheets / alerts | MOTION | Appear with a hard cut, inconsistent with the editor's `sheetUp` |
| m6 | Success | FEEDBACK | Static checkmark; no confirmation moment |

## 6. Out of scope
- Exit animations for modals (needs unmount-deferral state; exits are instant today)
- Loaders inside the legacy editor itself (it already has its own coherent motion system)

# FlowBlocks — Repository State & Current Status

**Branch note**: active work is on `migration/react-v1`. The legacy single-file app described below as "DONE" is still fully intact and zero-build internally, but it is no longer the whole product — a React/Vite shell now wraps it. See `MIGRATION.md` and the 2026-09-26 session log for the transition.

## Current Status: DONE (legacy IDE core, unchanged)
- **Core Architecture & Single-File IDE**: Self-contained single-file delivery (`flowblocks.html`), zero build step, Apple HIG token system, offline IndexedDB persistence. Now served inside the React shell via `LegacyFrame.jsx` (iframe) at `public/legacy/flowblocks.html` / `dist/legacy/flowblocks.html`, but the file itself and its constraints (pure DOM-free `FB.*` core, lazy 3D) are unchanged.
- **GraphIR & Bidirectional Sync**: Authoritative GraphIR model, 14 node shapes, Mermaid flowchart parser, serializer, and reconciliation preserving IDs, coordinates, and metadata.
- **2D Canvas**: 60fps pan/zoom, isolated node drag, port routing, auto-layout (LR/TB/RL/BT), declutter/magnetic repulsion, module drill-in with breadcrumbs, and command palette (`Cmd/Ctrl+K`).
- **WebGL 3D Depth Engine**: Lazy-loaded Three.js r149 / Anime.js (0 KB cost to 2D), 4 depth modes (`flat`, `layers`, `impact`, `diff`), orbital camera, 2D↔3D morphing, edge particle flows, status glow, and zero-dependency binary GLB export.
- **AI Integration**: Gemini REST adapter with multi-turn chat history, SSE streaming, and 3 modes: Ask (read-only QA), Plan (semantic diff preview before commit), and Build (direct application).
- **Static Analysis**: Pure linter checking for cycles (Tarjan SCC), SPOF hubs, orphans, sinks, and unlabeled edges.

## Current Status: DONE (SaaS shell, added on `migration/react-v1`)
- **React/Vite Shell**: `src/` — routing (`react-router-dom`), `LandingPage`, `LoginPage`, `DashboardPage` (project list, create/rename/duplicate/delete, offline-pending sync), `EditorPage` (hosts the legacy iframe), `ShellPage` (settings + billing), `ProtectedRoute`, `ErrorBoundary`.
- **Firebase Backend**: project `flowblockss` — Auth (email/password + Google), Firestore (`users`, `workspaces` + `members` subcollection, `projects`) with rules restricting `users.plan` to server-side (Admin SDK) writes only, Cloud Functions v2 (`functions/`, Node 22 ESM) for `aiGateway`, `getUsage`/`recordUsage`, `validateCoupon`, billing, and `razorpayWebhook`. CI/CD via `.github/workflows/` deploying `dist/` to Firebase Hosting.
- **Local project cache**: `services/localProjectCache.js` + `projectService.js` give offline-first project CRUD with sync-on-reconnect (`syncPendingProjects`), tested against emulated Firestore rules in `tests/firestore.rules.test.mjs`.
- **Razorpay Standard Checkout (live, not mocked)**: `functions/billing.js` creates real Razorpay orders (`pro`=₹999, `max`=₹2,499) tracked in Firestore `billingOrders/{orderId}`, verifies payment signatures with HMAC-SHA256 + `timingSafeEqual`, and promotes `users/{uid}.plan` via Admin SDK on success. `ShellPage.jsx` billing tab drives the full checkout flow (load `checkout.js` → create order → open modal → verify → refresh profile). Keys are Cloud Functions secrets (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`); only the public `VITE_RAZORPAY_KEY_ID` is a plain (gitignored) env var. **Open item**: `billing.js`/`webhooks.js` currently fall back to `process.env[KEY]` if `defineSecret(...).value()` is empty — confirm this is intentional (e.g. emulator convenience) before relying on secrets-only being the enforced path.

## In Progress / Next Scope
- **AI Plan Ghosting with Per-Block Accept/Reject**: Moving from all-or-nothing diff acceptance to granular per-block and per-edge review (legacy IDE, unaffected by the React migration).
- **Presentation Tour Mode**: Guided camera animation path stepping through annotated nodes and modules.
- **Version Time Tunnel**: Scrubbing historical version snapshots as stacked 3D spatial Z-slices.
- **Billing follow-through**: no UI yet for plan downgrade/cancellation, no subscription (recurring) billing — only one-time order-based upgrades are wired.

## Known Issues & Constraints
- **Cold-Start 3D Offline Limitation**: 3D view requires network connectivity on first launch to fetch Three.js and Anime.js from jsDelivr CDN; displays graceful fallback toast if offline.
- **IndexedDB Quotas in Private Browsing**: Private/incognito browsing windows may restrict IndexedDB; fallback to in-memory `Map` is automatic, but persistent saving requires manual JSON export.
- **High-Density Cross-Module Edges**: Deeply nested cross-module edges can occasionally cross block boundaries before auto-layout or magnetic repulsion (`Shift+M`) is invoked.
- **Two build surfaces**: the legacy app is edited directly as `flowblocks.html` but shipped via copies in `public/legacy/` and `dist/legacy/`; changes to the legacy IDE need to be mirrored/copied into the served path, or the iframe will show a stale build.

## Open Architectural Questions
1. **Desktop App Packaging**: Will FlowBlocks retain single-file HTML as its primary target for the legacy IDE, or package with Tauri/Vite for local filesystem `.mmd` watcher integration?
2. **Real-Time Collaboration**: When multiplayer editing is introduced, should GraphIR adopt CRDTs (e.g., Yjs) or an operation-based locking approach over the Store?
3. **External Status Ingestion**: What schema should be adopted for streaming live health/alert states from CI/CD, Prometheus, or Linear directly into `FBNode.status`?
4. **Iframe vs. native React editor**: Does the legacy IDE stay iframed indefinitely, or does the migration eventually port `Canvas`/`Store`/`FB.*` into React components sharing the SaaS shell's state?

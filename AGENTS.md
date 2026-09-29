# FlowBlocks — Agent Project Brief

Kept identical to `.claude/CLAUDE.md`. The code is the source of truth; if this file disagrees
with it, fix this file.

## What this is
FlowBlocks is a Visual Systems IDE, not a diagramming tool. An authoritative system model
(**GraphIR**) is kept in sync across Mermaid text, a direct-manipulation 2D canvas and a lazy
WebGL 3D depth view. It ships as a hosted SaaS: React 19 + Vite SPA, Firebase Auth / Firestore /
Cloud Functions / Hosting, Razorpay subscriptions (Free / Pro / Max), and Gemini behind a
metered Cloud Function gateway.

## Architecture
- `src/main.jsx` → `src/app/App.jsx`: routes. Everything except landing/login/404 is a lazy chunk.
- `/app/:projectId` → `src/pages/EditorPage.jsx`: loads the project, owns one
  `createEditorStore` + `createGraphActions` pair, autosave, and conflict resolution
  (`ConflictSheet`), and renders `src/features/editor/EditorShell.jsx`, the **native React editor**.
  There is no iframe and no postMessage bridge; `/legacy/:id` redirects to `/app/:id`.
- `src/core/graph/`: the pure GraphIR engine. It covers Mermaid parse/serialize/reconcile,
  mutations, modules, AI operations, layout (+ `src/workers/layout.worker.js`), analysis, depth
  and diff. It has **zero React/DOM imports**. `src/core/project/migrate.js` upgrades stored
  records.
- `src/features/editor/state/`: the single mutation pipeline. It holds `commit`, transactions,
  undo/redo, versions and the proposal/compare modes.
- `src/features/editor/{canvas,sidebar,inspector,ai,memory,view3d}/`: the UI. 3D (three.js) is
  its own lazy chunk.
- `src/services/`:
  - `projectService`: Firestore persistence, revision-checked transactions, an IndexedDB
    write-ahead cache and project quota.
  - `workspaceService`: bootstrap and live profile.
  - `billing`, `github`, `aiService`.
- `functions/`:
  - `aiGateway` + metering
  - Razorpay billing + webhooks
  - admin (TOTP)
  - GitHub App repo import
- `firestore.rules`: the authority for ownership and plan limits: node/edge/version counts, and
  the `projectQuota/{uid}` project cap.
- `public/legacy/flowblocks.html`: the frozen original single-file editor. It is excluded from
  the build and deploy (see `vite.config.js`); only `public/legacy/landingpage.html` is served. It is the parity
  oracle for `tests/core` and the stylesheet source for `scripts/build-editor-css.mjs`. **Do not
  modify it.** The root `flowblocks.html` is a standalone copy used by the legacy `test-*.mjs`
  scripts.

## Commands
| Task | Command |
|---|---|
| Dev server | `npm run dev` |
| Production build | `npm run build` |
| Graph engine parity + editor store | `npm run test:core` (run after any change to `src/core` or `src/features/editor/state`) |
| Client unit + plan drift | `npm run test:client` |
| Functions | `npm run test:functions` |
| Firestore rules (starts emulator, needs Java) | `npm run test:rules:isolated` |
| Services vs real rules (Auth + Firestore emulators) | `npm run test:integration` |
| Browser E2E (headless Chrome/Edge, `CHROME_PATH` to override) | `npm run test:e2e` |

## Invariants
1. **GraphIR is authoritative.**
   - Mermaid is an interchange format.
   - Reconcile preserves ids, positions, module membership and rich fields (`type`, `status`,
     `notes`, `tags`, `owner`).
2. **One mutation pipeline.**
   - Every graph change goes through `store.commit` / `graphActions`, for humans and AI alike.
   - AI output is a validated operation list, never a direct store write. Ask never mutates.
   - Invalid output leaves the graph untouched.
3. **Modules are not groups.** Modules are containers (`node.parent` → module id; nesting, enter
   and exit, lock, cycle prevention). Groups are visual membership only.
4. **The core stays pure.** No `window`, `document` or React in `src/core`.
5. **Plan limits live in three places.** `functions/plans.js` + `firestore.rules` are the
   authority, and `src/features/entitlements.js` is the client mirror.
   `tests/plans.drift.test.mjs` pins them together, so change all three at once.
6. **Project creation reserves a quota slot.** Every creation path goes through
   `projectService.createProject`, which reserves a `projectQuota` slot in the same transaction.
   Rules refuse creates that don't.
7. **Never overwrite a newer cloud revision silently.**
   - Saves are revision-checked.
   - Conflicts go to `ConflictSheet`, and the losing side is kept as a recovery snapshot.
8. **2D never depends on WebGL.** 3D loads on demand.
9. **Use design tokens** (`src/styles/tokens.css`; the editor uses the legacy tokens in
   `fb-editor.css`). No hardcoded hex colors in component logic.
10. **Telemetry describes behavior, never content.** Send events only through `src/services/telemetry.js` `track()`. It forwards numbers and allowlisted enum tokens; labels, Mermaid, notes, names and prompts are never sent.
11. **No production actions from an agent session.**
    - Do not deploy rules or functions.
    - Do not touch production data or live Razorpay settings.
    - Record the required steps under "Blocked" in `AUTONOMOUS-LOOP.md`.

## Docs
- `AUTONOMOUS-LOOP.md`: the current task board, health and deploy steps.
- `docs/react-rebuild/`: the GraphIR contract, the interaction contract, legacy behavior and the
  migration roadmap.
- `FLOWBLOCKS-REPO-MASTER-AUDIT.md`: a pre-migration audit snapshot. Several findings have since
  been fixed; see `AUTONOMOUS-LOOP.md`.
- `GITHUB-INTEGRATION.md`, `GITHUB-SESSION-HANDOFF.md`, `functions/README.md`,
  `SUBSCRIPTION_PLAN.md`.

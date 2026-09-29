# FlowBlocks repository master audit

**As of:** 27 September 2026  
**Method:** Source inspection of the tree that exists today. Claims below are tied to files, functions, and call sites. README, `AGENTS.md`, `MIGRATION.md`, and `.agents/docs/` were read only as claims to check. Several of those documents describe an older product (single HTML file, no Firebase). They are stale.

**What was not done:** No code was changed except this document. No live Firebase project, Razorpay account, or Gemini key was called. “WORKING” means the code path is wired end to end in source. It does not mean it was executed against production credentials in this audit.

---

# PART 1 — EXECUTIVE PRODUCT RECONSTRUCTION

## 1. What is FlowBlocks?

FlowBlocks is a browser application for designing a software system as a graph. The graph is stored as **GraphIR** (`flowblocks.html` typedefs around lines 1294–1300): a project, a board, nodes (“blocks”), edges (“connections”), groups, modules, notes, and metadata. The same graph is shown as a direct-manipulation 2D canvas, as Mermaid flowchart text, and, on demand, as a WebGL 3D depth view. An AI dock can ask questions about that graph or propose GraphIR operations that the user reviews before they land.

The product the user actually opens today is **not** a React canvas. It is a Vite + React shell (`src/main.jsx` → `src/app/App.jsx`) that:

- serves a marketing page by iframe-ing `public/legacy/landingpage.html`
- signs the user in with Firebase Auth
- lists and stores projects in Firestore, with an IndexedDB cache
- opens the editor by iframe-ing `public/legacy/flowblocks.html?external=1`

`flowblocks.html` at the repo root is **byte-identical** to `public/legacy/flowblocks.html` (SHA-256 prefix `BC67893064E97B20`, 771,591 bytes). Opening the root file directly still runs the older, fully local editor. The hosted app (`firebase.json` → `dist/`, SPA rewrite to `index.html`) runs the React shell.

## 2. Who appears to be the intended user?

Someone designing or explaining a system: services, data stores, decisions, modules, owners, notes, risks. The empty canvas copy says “What are you building?” and offers paste-Mermaid, describe-with-AI, or place blocks (`#empty` in `flowblocks.html`). The login tagline says “A visual systems IDE for building big things with AI.” Plans (`src/pages/PlansPage.jsx`) sell project size, AI request counts, named versions, and 3D export. There is no team-invite UI. The only workspace kind the rules allow is `personal`.

A second, separate user exists: one hardcoded administrator email in `functions/admin.js` and `src/components/AdminRoute.jsx`, gated by TOTP, for user counts, plan overrides, and the Gemini API key.

## 3. What is the main user workflow?

Signed-in path:

1. `/` landing (iframe).
2. `/login` email/password, Google, or password reset.
3. `/app` dashboard: list projects, create, rename, duplicate, delete, import a GraphIR JSON file.
4. `/app/:projectId` editor iframe: edit the graph, Mermaid, modules, notes, versions, memory, AI, optional 3D.
5. Edits debounce through `postMessage` into Firestore `projects/{id}.serializedState`, with a local IndexedDB copy first.

Standalone path (open `flowblocks.html` with no `?external=1`): skip accounts. Projects live in IndexedDB database `flowblocks`. The in-editor home (`Home`) is the project list.

## 4. What are the major product surfaces?

| Surface | Where it actually lives |
|---|---|
| Landing | `LandingPage` → iframe `/legacy/landingpage.html` |
| Auth | `LoginPage` + `AuthContext` |
| Project dashboard | `DashboardPage` (hosted). `Home` inside the editor (standalone only) |
| Editor | iframe `LegacyFrame` → `flowblocks.html` |
| Account | `ShellPage` at `/settings` |
| Plans, trial, pay, billing | `PlansPage`, `TrialConfirmPage`, `PaymentPage`, `PaymentProcessingPage`, `PaymentSuccessPage`, `BillingPage`, `BillingErrorPage` |
| Admin | `/admin` |
| Upgrade prompts | `UpgradeSheet`, triggered by the iframe |

There is no React component named `TopBar`, `LeftSidebar`, `FlowBlocksCanvas`, `AIComposer`, or `CommandPalette`. Those jobs are the toolbar, `#sidebar`, `Canvas`, `AI`, and `Palette` inside `flowblocks.html`.

## 5. What is the central product loop?

Edit GraphIR → see it on the canvas and in Mermaid → optionally ask or propose changes with Gemini → save a named version → the record autosaves.

In the hosted app the autosave leaves the iframe (`Store.persist` in external mode calls `Bridge.send('snapshot')`) and `EditorPage` writes Firestore. In standalone mode `Store.persist` writes IndexedDB `flowblocks`.

## 6. What data does the product fundamentally operate on?

A GraphIR document: `project`, `board`, `nodes`, `edges`, `groups`, `modules`, `notes`, `metadata`. Around it: version snapshots, per-context viewports, a separate local “memory” store (notes, links, images, PDFs), chat transcripts, and settings. Hosted persistence wraps the editor record in one Firestore string field, `serializedState`.

## 7. What makes it different from a normal diagram editor?

The code treats the graph as a system model, not a picture. Nodes carry `type`, `status`, `owner`, `tags`, `description`. Edges carry `relationshipType` and `description`. Modules are real containers (`node.parent` points at a module id), with breadcrumbs and enter/exit. Notes have kinds `note | decision | assumption | risk`. `FB.analyze` emits structural findings (orphans, dead ends, cycles, hubs, unlabeled edges, duplicate labels, isolated modules). 3D height comes from `FB.depth` (type/group/tag/flow, blast radius, or version diff) and is **not** written back as node `z`.

## 8. What makes it different from a Mermaid editor?

Mermaid is an interchange format. `FB.parseMermaid` builds GraphIR. `FB.serialize` emits Mermaid. `FB.reconcile` is written to keep ids, positions, and rich fields when the text changes. The canvas can create structure Mermaid does not fully express (module lock, relationship types, annotation kinds, 3D prefs). Only `flowchart` / `graph` headers are accepted. Sequence, class, state, ER, and similar diagram types are rejected with an error string.

## 9. What makes it different from an AI chat interface?

Ask mode answers from a JSON slice of the graph and does not mutate it. Plan mode returns a list of typed operations (`FB.OP_TYPES`) shown as a checklist preview. Build mode applies only small, non-destructive proposals immediately; larger or destructive ones go through the same preview. Apply writes the graph through `App.replaceGraph` / `Store.commit`, which is undoable. A recovery version snapshot is saved before an accepted proposal (`AI.apply`).

## 10. Current product thesis, from the implementation

A signed-in user keeps system graphs in their personal Firebase workspace, edits them in the existing visual IDE, and pays (Razorpay, INR, monthly) to raise limits on project count, graph size, named versions, AI calls, and a few 3D exports. The IDE itself was built first as a local single file. Accounts, cloud save, metering, and billing were wrapped around it. Team workspaces, coupons, and several “linked module” fields are schema or stubs, not product.

### One-sentence product definition

FlowBlocks is a browser IDE that keeps one system graph as the source of truth and shows it as a canvas, as Mermaid, and as an optional 3D depth view, with Gemini able to read that graph or propose reviewed edits, and with Firebase accounts plus Razorpay plans wrapped around the editor.

### 30-second explanation

You sign in, create a project, and edit blocks and connections on a canvas. The same model is visible as Mermaid text. You can nest modules, attach notes, decisions, assumptions, and risks, save named versions, and open a 3D view whose floors come from type, flow, blast radius, or a version diff. Ask mode explains the graph. Plan and Build propose operations you can apply or reject. The hosted app stores the whole project as JSON in Firestore and caches it in IndexedDB. Free, Pro, and Max limits are partly enforced in the editor and in Firestore rules; AI call counts are enforced in a Cloud Function before Gemini is called.

### Detailed product definition

The authoritative editor is `flowblocks.html` (~13,080 lines): HTML, CSS, and one script. Namespaces that matter: `FB` (pure graph algorithms), `Store` (graph, undo, versions), `UI` (selection, module context, viewport, mode), `Canvas`, `MM` (Mermaid panel), `Inspector`, `AI`, `View3D`, `IO`, `Palette`, `Sheets`, `Home`, `DB`, `Memory`, `Settings`, `Security`, `Bridge`.

The React app (`package.json` name `flowblocks-react`, React 19, React Router 7, Firebase JS SDK 12, Vite 7) owns URLs, auth, the dashboard, billing pages, and the iframe bridge. It does not own GraphIR mutations.

Cloud Functions (`functions/`, Node 22, `us-central1`) own Gemini (`aiGateway`), AI metering, Razorpay subscriptions and webhooks, invoices, a stub coupon callable, and an admin TOTP console.

Two persistence worlds coexist:

- **Hosted:** Firestore `projects` + IndexedDB `flowblocks-saas`.
- **Standalone file:** IndexedDB `flowblocks` + `projectVersions`. The iframe explicitly does not write that database (`Home.openExternal`, `Store.persist` when `EXTERNAL_MODE`).

---

# PART 2 — REPOSITORY MAP

```text
Application (what users run)
├ React shell          src/          Vite app, routes, auth, dashboard, billing, admin
├ Editor (real IDE)    flowblocks.html  == public/legacy/flowblocks.html
├ Landing              landingpage.html  ≈ public/legacy/landingpage.html  (not byte-identical)
├ Boot of the SPA      index.html → src/main.jsx → src/app/App.jsx
└ Hosted build         dist/         Firebase Hosting public dir (generated; not source of truth)

Graph engine           inside flowblocks.html, object FB
├ parse / serialize / reconcile     FB.parseMermaid, FB.serialize, FB.reconcile
├ mutations                         FB.mut, FB.applyOp, FB.applyOps
├ layout                            FB.layout, FB.runLayout, FB.LayoutJob (Web Worker)
├ depth                             FB.depth
├ diff / analysis                   FB.diff, FB.analyze
└ ids                               FB.uid

AI
├ in editor            GeminiAdapter, AI, prompts OPS_SYSTEM / ASK_SYSTEM / GEN_SYSTEM
├ transport, hosted    iframe postMessage ai-request → LegacyFrame → callable aiGateway
└ transport, standalone  browser fetch to generativelanguage.googleapis.com with a user key

Persistence
├ hosted projects      src/services/projectService.js + localProjectCache.js (IndexedDB flowblocks-saas)
├ standalone projects  DB in flowblocks.html (IndexedDB flowblocks, store projects + projectVersions)
├ editor memory        IndexedDB flowblocks-memory (manifest, blobs, chunks, summaries)
├ key vault            IndexedDB flowblocks-security (standalone Gemini key)
└ settings / chat / fact-memory   localStorage keys fb.settings, fb.chat.*, fb.memory.*

Integrations
├ Gemini               functions/ai.js and, standalone only, GeminiAdapter._fetch
├ Razorpay             functions/billing.js, functions/webhooks.js, checkout.js in the browser
├ Google Auth          AuthContext googleLogin
└ none found           GitHub repos, Figma, Google Drive as product features

Auth                   src/features/auth/AuthContext.jsx, src/firebase/config.js
Billing                src/services/billingService.js, src/pages/*Payment*, functions/billing.js
Analytics              Firebase Analytics init in config.js; no product event calls found in src/
Utilities              src/components/ui/*, entitlements.js, theme.js
Legacy / parallel
├ root flowblocks.html and landingpage.html     opened directly, not what Hosting serves
├ in-editor Home                                hidden while ?external=1
├ functions/coupons.js                          stub
└ .agents/docs, AGENTS.md, MIGRATION.md         older architecture write-ups
```

## Entry points

| Entry | Role | Active? |
|---|---|---|
| `index.html` + `src/main.jsx` | SPA bootstrap. `initTheme()`, then `createRoot` | Yes, for `npm run dev` and Hosting |
| `src/app/App.jsx` | All routes | Yes |
| `public/legacy/flowblocks.html` | Editor document loaded by `LegacyFrame` | Yes, hosted editor |
| `flowblocks.html` | Same bytes as the public copy. `boot()` on `DOMContentLoaded` | Yes, if opened directly. Not what Hosting serves as the app |
| `public/legacy/landingpage.html` | Landing document | Yes, via `LandingPage` |
| `functions/index.js` | Cloud Functions export surface | Yes, when deployed |
| `firebase.json` | Hosting `dist`, Firestore rules/indexes, Functions, emulators | Yes |

## Bootstrapping

1. **SPA:** `main.jsx` calls `initTheme()` (reads `localStorage['fb.settings'].theme`) and renders `App` inside `AuthProvider` and `BrowserRouter`.
2. **Auth:** `onAuthStateChanged` → `ensurePersonalWorkspace` transaction on `users`, `workspaces`, `workspaces/{id}/members`.
3. **Editor iframe:** `LegacyFrame` sets `src` to `/legacy/flowblocks.html?external=1`. On iframe `ready`, parent posts `config` (plan entitlements + AI usage) and `load` (project record).
4. **Editor `boot()`:** theme, canvas typography, `Canvas.init`, `MM.init`, `AI.init`, `Palette.init`, `Bridge.init`. If `EXTERNAL_MODE`, it does **not** open IndexedDB projects. Otherwise it opens `Settings.lastProject` or creates an example.

## Routing

One router: `react-router-dom` in `App.jsx`. Firebase Hosting rewrites `**` → `/index.html`.

| Path | Page | Guard |
|---|---|---|
| `/` | `LandingPage` | public |
| `/login` | `LoginPage` | public; redirects to `/app` if already signed in |
| `/app` | `DashboardPage` | `ProtectedRoute` |
| `/app/:projectId` | `EditorPage` | `ProtectedRoute` |
| `/settings` | `ShellPage` page=`settings` | `ProtectedRoute` |
| `/plans` | `PlansPage` | `ProtectedRoute` |
| `/plans/confirm` | `TrialConfirmPage` | `ProtectedRoute` |
| `/billing` | `BillingPage` | `ProtectedRoute` |
| `/billing/pay` | `PaymentPage` | `ProtectedRoute` |
| `/billing/processing` | `PaymentProcessingPage` | `ProtectedRoute` |
| `/billing/success` | `PaymentSuccessPage` | `ProtectedRoute` |
| `/billing/error/:kind` | `BillingErrorPage` | `ProtectedRoute` |
| `/admin` | `AdminPage` | `AdminRoute` (email + TOTP) |
| `*` | `NotFoundPage` | public |

There is no second router inside the editor. Module navigation is `UI.ctx` plus breadcrumbs, not URLs.

`ProtectedRoute` blocks on missing Firebase config, missing user, or failed `ensurePersonalWorkspace`. It does not check email verification.

## Major files

| Path | Responsibility | Called by | Depends on | Active | Legacy | Duplicated |
|---|---|---|---|---|---|---|
| `src/app/App.jsx` | Routes | `main.jsx` | pages, auth | yes | no | no |
| `src/firebase/config.js` | Firebase app, auth, Firestore, functions, analytics, optional emulators | almost all `src/` | env / hardcoded fallbacks | yes | no | no |
| `src/features/auth/AuthContext.jsx` | Session, profile | every protected page | `workspaceService` | yes | no | no |
| `src/services/workspaceService.js` | Create personal workspace | auth | Firestore | yes | no | no |
| `src/services/projectService.js` | CRUD + revision sync | dashboard, editor | Firestore, cache, `projectState` | yes | no | overlaps `DB` in the HTML file |
| `src/services/localProjectCache.js` | IndexedDB `flowblocks-saas` | `projectService` | IndexedDB | yes | no | separate DB from editor `flowblocks` |
| `src/services/projectState.js` | Record shape, counts | project service, entitlements counts | none | yes | no | shape also defined in `FB.emptyGraph` |
| `src/services/billingService.js` | Callables + Firestore listeners | billing pages, editor AI usage | Functions, Firestore | yes | no | no |
| `src/features/entitlements.js` | Client plan table | dashboard, editor, billing, plans | must match `functions/plans.js` | yes | no | duplicated server table |
| `src/components/LegacyFrame.jsx` | iframe bridge | landing, editor | Functions `aiGateway` | yes | the frame content is the legacy IDE | no |
| `flowblocks.html` | Entire IDE | iframe or direct open | browser, CDNs for 3D/embeddings | yes | the architecture is the original app | identical to `public/legacy/flowblocks.html` |
| `functions/ai.js` | Gemini proxy | iframe via parent | Secret `GEMINI_API_KEY`, metering | yes | no | request shape copied from `GeminiAdapter` |
| `functions/billing.js` | Razorpay subscriptions | payment pages | Razorpay secrets | yes, if secrets and Razorpay are configured | no | no |
| `functions/webhooks.js` | Plan changes | Razorpay HTTP | webhook secret | yes, if Razorpay is pointed at it | no | no |
| `functions/coupons.js` | Always rejects | nothing in `src/` | none | shell | stub | no |
| `functions/admin.js` | TOTP admin, key rotation | `/admin` | Secret Manager, Firestore | yes | no | email also hardcoded in `AdminRoute` |
| `firestore.rules` | Client access control | Firestore | — | yes | no | limits also checked in `Store.commit` |

---

# PART 3 — COMPLETE FEATURE INVENTORY

Status words used below:

- **WORKING** — UI and logic are connected; persistence or backend is the one the code actually uses.
- **MOSTLY WORKING** — main path is real; a gap is called out in Evidence.
- **PARTIAL** — real code, incomplete behavior.
- **UI ONLY** — control exists; the action does not do the product thing.
- **BACKEND ONLY** — server function exists; no product UI calls it.
- **MOCK** — fixed fake response.
- **EXPERIMENTAL** — real, but a stress/demo/dev path.
- **LEGACY** — still runnable, not the hosted path.
- **DUPLICATE** — a second implementation of something else.
- **UNUSED** — defined, no caller found.
- **UNKNOWN** — cannot confirm behavior without a live provider.

| Feature | Category | UI | Logic | Persistence | Backend | Status | Evidence |
|---|---|---|---|---|---|---|---|
| Create block | Graph | Yes (double-click, N, empty state, palette) | `App.addBlockCenter`, `FB.makeNode` | with project | no | WORKING | `boot()` binds `#empty-blank`; `onKey` N |
| Delete block / edge | Graph | Yes (Delete, context) | `App.deleteSelection`, `FB.mut.deleteNodes/deleteEdges` | with project | no | WORKING | `onKey` Delete/Backspace |
| Duplicate block | Graph | Yes (⌘/Ctrl+D, palette) | `FB.mut.duplicate` copies node, module subtree, internal edges | with project | no | WORKING | `onKey` mod+D |
| Rename block | Graph | Yes (Enter, inspector) | `App.startRename`, inspector edits | with project | no | WORKING | `onKey` Enter |
| Rename project | Graph | Yes (`#proj-name`) | `Store.commit` on name | with project | hosted save includes name | WORKING | `boot()` change handler |
| Resize block | Graph | Yes (E edit mode, handles) | `Store.begin/end`, node `w`/`h` | with project | no | WORKING | `#btn-edit-mode`, gesture `resize` |
| Scale block | Graph | Yes (`[`, `]`, `0`) | `App.scaleSelection` uses `scale` | with project | no | WORKING | `onKey` |
| Multi-select | Graph | Yes (shift/meta click, marquee) | `UI.sel.nodes` Set | ephemeral | no | WORKING | `Canvas` pointerdown marquee |
| Drag | Graph | Yes | `Store.begin` during drag, one undo on end | positions in graph | no | WORKING | gesture `drag` |
| Grid snap | Graph | No snap control found | No drag-to-grid function found | — | — | UNUSED | “snap” hits are undo snapshots, not a grid |
| Connect | Graph | Yes (ports) | `FB.makeEdge`, self-edge rejected in AI ops; UI connect gesture | with project | no | WORKING | gesture `connect` |
| Reconnect | Graph | Yes (edge knobs) | `App.reconnect` | with project | no | WORKING | gesture `reconnect` |
| Edge label | Graph | Yes | edge `label` | with project | no | WORKING | inspector / Mermaid `\|text\|` |
| Edge stroke / arrowhead | Graph | Via Mermaid + model | `stroke` solid/dotted/thick/invisible; `head` arrow/none/circle/cross; `bidir` | with project | no | WORKING | `classifyEdge`, `FB.makeEdge` |
| Relationship type | Graph | Inspector | `REL_TYPES` list | with project | no | WORKING | `REL_TYPES` near `Inspector` |
| Arrow style curved/straight | Graph | Layout menu | `board.arrowStyle` | with project | no | WORKING | `App.setArrowStyle` |
| Groups | Graph | ⌘/Ctrl+G | `FB.mut.createGroup` | with project | no | WORKING | subgraphs also become groups on import |
| Groups → modules | Graph | Toolbar button + layout menu | `FB.mut.convertAllGroupsToModules` | with project | no | WORKING | `#btn-groups-to-modules` |
| Modules create / enter / exit | Modules | ⌥⌘G, double-click module, Escape | `UI.ctx`, `FB.modulePath`, breadcrumbs `#crumbs` | `parent` on nodes | no | WORKING | `Canvas.goTo` |
| Module collapse flag | Modules | On create, collapsed defaults true | `module.collapsed` | with project | no | WORKING | `FB.mut.createModule` |
| Module lock | Modules | Inspector toggle | `FB.isNodeLocked` blocks drag/edit | with project | no | WORKING | inspector “Locked” |
| Linked / master modules | Modules | No control found that sets `linked: true` | Fields exist, always created null/false | stored if set | no | PARTIAL | typedef `masterModuleId`, `linked`; create sets `linked: false` |
| Module Mermaid scope | Mermaid | “This module” / “Whole project” | `MM` scope buttons | text derived | no | WORKING | `#mm-scope` |
| Zoom / pan / fit / 100% | Canvas | Zoom control, wheel, space-pan, ⌘0, ⇧1 | `Canvas.zoomBy`, `setVp`, `fit` | viewport in `viewports.root` | no | WORKING | zoom buttons in `boot()` |
| Minimap | Canvas | Yes | click/drag navigates | ephemeral | no | MOSTLY WORKING | hidden by CSS at ≤900px |
| Grid background | Canvas | `#grid` | visual only | no | no | WORKING | not a snap grid |
| Auto layout | Canvas | Layout menu, ⇧A | `FB.runLayout` algorithms: layered, smart, tree, radial, swimlanes, modules, cluster, pack | writes x/y | no | WORKING | `Palette.commands` |
| Layout in a worker | Canvas | Automatic for the job | `FB.LayoutJob` posts to a blob Worker | — | no | WORKING | `FB.LayoutJob` |
| Declutter / magnetic repulsion | Canvas | M toggle, ⇧M run | `Canvas.runMagneticRepulsion` | positions | no | WORKING | `#btn-magnet` |
| Spacing scale | Canvas | Layout menu | `App.scaleDiagram(1.25/0.8)` | positions | no | WORKING | layout menu |
| Text alignment | Canvas | Palette + inspector | node `align`, global `canvasFontAlign` | settings + node | no | WORKING | `Settings.applyCanvasTypography` |
| Keyboard nudge | Canvas | Arrows, shift = 40px | `App.nudge` | positions | no | WORKING | `onKey` |
| Undo / redo | History | Buttons, ⌘Z, ⌘⇧Z, ⌘Y | `Store.doUndo/doRedo`, delta ops or full snapshot | undo stack is memory-only | no | WORKING | cleared on project load |
| Mermaid import | Mermaid | Paste sheet, empty state | `FB.parseMermaid` → `IO.loadParsed` | graph | no | WORKING | flowchart/graph only |
| Mermaid export / copy | Mermaid | Export menu, `#mm-copy` | `FB.serialize` | download or clipboard | no | WORKING | `IO.copyMermaid` |
| Mermaid ↔ canvas sync | Mermaid | Textarea | `MM` debounced reconcile | graph | no | WORKING | `MM.syncFromGraph` on open |
| Mermaid errors | Mermaid | `#mm-errors` | parser `errors` / `partial` | `metadata.unsupported` | no | WORKING | click/linkStyle/accTitle stored as unsupported |
| Shapes | Mermaid | 14 shapes in `SHAPES` | parser + canvas glyphs + 3D | `node.shape` | no | WORKING | `FB.SHAPE_SYNTAX` |
| Notes / decisions / assumptions / risks | Metadata | Inspector, palette | `g.notes[]` kinds | in graph | no | WORKING | `KINDS` |
| Type, status, owner, tags, description | Metadata | Inspector | node fields; status list planned/in progress/done/blocked | in graph | no | WORKING | `STATUSES`, `#type-options` |
| Structure analysis | Metadata | Palette “Find problems” is AI; `FB.analyze` is local | `FB.analyze` | not stored as a report | no | WORKING | used as findings; AI “problems” is a separate prompt |
| 3D view | 3D | D, `#btn-3d` | `View3D.enter` loads Three r149 + Anime.js 4.5.0 from jsDelivr | viewport mode in `viewports.__view3d` | no | WORKING | WebGL failure toast, stays in 2D |
| 3D modes flat / layers / impact / diff | 3D | HUD keys 1–4 | `FB.depth` | mode in viewport record | no | WORKING | impact needs a selection |
| 3D orbit, pan, zoom, select, raycast | 3D | Pointer + keys | `View3D.bindInput`, `Raycaster` | camera in viewport | no | WORKING | |
| 3D idle orbit + guided tour | 3D | HUD | `View3D.toggleOrbit`, tour | settings `v3dOrbit` | gated | MOSTLY WORKING | `Entitlements.threeDFull` blocks these two; opening 3D itself is not blocked |
| 3D PNG snapshot | 3D | Export when 3D is on | `View3D.snapshot` | file download | gated Pro+ | WORKING | `snapshotExport` |
| GLB export | 3D | Export when 3D is on | `FB.glb` hand-built glTF | file download | gated Max | WORKING | `glbExport` |
| AI Ask | AI | Dock mode | `AI.run('ask')` streams or, hosted, one-shot | chat in localStorage | hosted: `aiGateway` | WORKING | does not mutate graph |
| AI Plan | AI | Dock mode | JSON ops → proposal checklist | proposal is ephemeral until apply | same | WORKING | `AI.showProposal` |
| AI Build | AI | Dock mode | ≤3 non-destructive ops apply immediately; else proposal | apply commits graph | same | WORKING | `destructive` regex |
| AI quick actions | AI | Palette | explain, problems, deps, simplify, missing, risks, document, alternative | — | same | WORKING | `AI.quick` |
| AI generate project | AI | Sheet, empty state | `AI.generateProject` → Mermaid → parse | replaces/loads graph | same | WORKING | `Sheets.generate` |
| AI explain version diff | AI | Compare flow | `AI.explainDiff` | — | same | WORKING | around line 10400 |
| Context scopes | AI | `#ai-ctx` | selection+neighbors, else module, else first 300 nodes | — | no | WORKING | `AI.context` |
| Proposal apply / reject | AI | Sheet buttons | `AI.apply` saves an auto version first | version + graph | no | WORKING | |
| Slash memory | AI | Typed in dock | `/remember`, `/remember-project`, `/forget`, `/clear` | localStorage facts + chat | no | WORKING | `AI._handleSlashCommand` |
| Fact memory | AI | Those commands + settings | `MemoryStore` | `fb.memory.global`, `fb.memory.{projectId}` | no | WORKING | injected via `contextString` |
| Rich memory (notes, links, images, PDFs) | Memory | Sidebar tab Memory | `Memory.addText/addLink/addBlob` | IndexedDB `flowblocks-memory` | no | MOSTLY WORKING | local only; not in Firestore blob by design |
| RAG embeddings | Memory | Automatic on text/link save | `@xenova/transformers` all-MiniLM from CDN | chunks + vectors in IndexedDB | no | PARTIAL | image/PDF text “not wired up yet” (`Memory.indexForRag`) |
| CAG summaries | Memory | Background | `Memory.refreshSummaryIfStale` calls Gemini | IndexedDB `summaries` | AI | PARTIAL | best-effort; failures logged |
| Auto fact extract | AI | Every 5th AI turn | `_tryAutoExtract` | localStorage auto facts | AI | PARTIAL | silent on failure |
| Named versions | Versions | ⌘S, toolbar | `Store.saveVersion` | inside project record; standalone also `projectVersions` store | rules check `versionCount` | WORKING | Free cap 7, client and rules |
| Auto snapshots | Versions | Before restore and before AI apply; cap 25 | `auto: true` pruned | same | not counted in Free cap | WORKING | `autos.length > 25` |
| Compare / restore | Versions | Compare button | `Sheets.compare`, `Store.restoreVersion` | graph | no | WORKING | restore keeps project id/name via `keepProject` |
| Undo vs versions | Versions | Both exist | undo is session stack; versions are named snapshots | undo not persisted | no | WORKING | `Store.load` clears undo |
| Projects list/create/rename/delete/duplicate | Projects | Dashboard | `projectService` | Firestore + cache | rules | MOSTLY WORKING | duplicate and JSON import skip the Free project-count check |
| Import GraphIR file | Projects | Dashboard “Open file…” | `createProject(..., sourceRecord)` | cloud | rules | WORKING | requires `graph.nodes` array |
| Recents / last opened | Projects | Sort by `updatedAtMs` | hosted: list order. Standalone: `fb.settings.lastProject` | both | no | WORKING | external mode does not write `lastProject` |
| Email/password auth | Auth | Login | `createUserWithEmailAndPassword`, `signInWithEmailAndPassword` | Firebase Auth local persistence | Auth | WORKING | |
| Google auth | Auth | Button | `signInWithPopup` | same | Auth | WORKING | |
| Password reset | Auth | Mode on login | `sendPasswordResetEmail` | email | Auth | WORKING | |
| Route protection | Auth | — | `ProtectedRoute` | — | — | WORKING | |
| Personal workspace | Workspaces | No chooser | `personal_{uid}` | Firestore | rules | WORKING | only kind allowed |
| Members, roles, invites | Workspaces | No UI | rules allow a single owner member create | — | — | UNUSED | `role: 'owner'` only |
| localStorage settings | Storage | Settings sheet | `Settings` | `fb.settings` | no | WORKING | theme shared with React via `storage` event |
| IndexedDB editor projects | Storage | Standalone home | `DB` | `flowblocks` v2 | no | LEGACY | not used when `?external=1` |
| IndexedDB cloud cache | Storage | Automatic | `localProjectCache` | `flowblocks-saas` | no | WORKING | |
| Firestore project sync | Storage | Save status in editor title | `saveProjectRecord` revision transaction | `projects` | rules | MOSTLY WORKING | conflict stops further cloud writes |
| Offline queue | Storage | “sync pending” | `pending` / `pendingCreate` / `pendingDelete` | cache | retries on `online` | MOSTLY WORKING | conflict is manual |
| Free / Pro / Max | Plans | `/plans` | `PLAN_CONFIG` and `functions/plans.js` | `users.plan` | webhook + admin | MOSTLY WORKING | see billing gaps |
| Project limit 3 | Plans | Upgrade sheet on “New project” | `canCreateProject` | not in rules | no | PARTIAL | bypass via duplicate, import, or a modified client |
| Node / edge limits | Plans | Toast + upgrade prompt | `Store.commit` | rules on integer counts | rules | MOSTLY WORKING | rules trust client-supplied counts, not the JSON |
| AI monthly cap | Plans | Billing usage bar | `reserveAiRequest` | `aiUsage/{uid}` | yes | WORKING | server is the authority |
| Razorpay checkout | Billing | Pay page | `startSubscription` + Checkout.js | `subscriptions/{uid}` | yes | MOSTLY WORKING | needs secrets, webhook URL, and a live test; not executed here |
| Cancel subscription | Billing | Billing page | `cancelSubscription` | subscription + maybe `users.plan` | yes | MOSTLY WORKING | cycle-end vs immediate depends on Razorpay webhook timing |
| Invoices | Billing | List + PDF link | `recordInvoiceFromWebhook` | `invoices` | webhook `invoice.paid` | PARTIAL | code comments say GST field names must be verified in test mode |
| Coupons | Billing | No UI | `validateCoupon` returns `valid: false` | none | callable | MOCK | “Coupons are not active during public beta.” |
| Command palette | Commands | ⌘K, `/` | `Palette` | — | no | WORKING | |
| Search | Commands | ⌘F | `FB.searchNodes` + notes | — | no | WORKING | search pill hidden ≤900px; shortcut remains |
| Onboarding | Onboarding | Empty canvas + example flowchart | `FB.EXAMPLE` | — | no | PARTIAL | no multi-step tour of the 2D editor; 3D has a guided tour |
| Theme | Settings | Settings + system | `fb.settings.theme`; React `initTheme` | localStorage | no | WORKING | |
| Canvas / UI font | Settings | Zoom cluster + settings | CSS variables | localStorage | no | WORKING | |
| Standalone Gemini key vault | Settings | Admin & Security button | WebAuthn + PBKDF2 vault | IndexedDB `flowblocks-security` | no | LEGACY | hosted mode does not use the key (`EXTERNAL_MODE` skips `_guard`) |
| Admin TOTP console | Admin | `/admin` | `adminTotp*` | `adminAuth`, `adminSessions` | yes | WORKING | one email |
| Admin set plan | Admin | Users table | `adminSetUserPlan` writes `users.plan` | Firestore | yes | PARTIAL | does not create or cancel a Razorpay subscription |
| Admin Gemini key | Admin | Form | Secret Manager version | secret + `adminConfig/geminiKey` | redeploy required for `defineSecret` | PARTIAL | UI says redeploy required |
| Prompt builder on landing | Integrations | Landing “Build your hand-off prompt” | Copies a **canned** Mermaid sample for Claude/Codex/Cursor/Other | none | no | WORKING as a demo | `promptParts()` uses `D.SYSTEM_MMD`, not the user’s project |
| Landing 3D / scroll scenes | Landing | Yes | Self-contained SVG/JS in `landingpage.html` | none | no | WORKING | not the editor `View3D` |
| GitHub / Figma / Drive | Integrations | No | No client or function calls found | — | — | UNUSED | only `.github/workflows` for CI/deploy |
| Stress generators | Dev | Command palette | `FB.generateStress` up to 10,000 nodes | can be saved if limits allow | plan limits apply on commit | EXPERIMENTAL | palette labels “Stress demo” |
| `serviceHealth` callable | Ops | No UI | returns `{ok:true}` | no | auth required | BACKEND ONLY | `functions/index.js` |
| `getUsage` callable | Ops | No UI | reads `aiUsage` | — | yes | BACKEND ONLY | billing page listens to Firestore instead |
| Firebase Analytics | Ops | No UI | `getAnalytics` if supported | Google | Firebase | PARTIAL | no custom events in `src/` |
| Firebase Storage | Ops | Bucket name in config | no `getStorage` usage | — | — | UNUSED | |

---

# PART 4 — USER EXPERIENCE MAP

### First visit

1. `/` loads `LandingPage`, which iframes `/legacy/landingpage.html`. Scroll scenes, a fake system diagram, and the prompt builder run inside that file. They do not create an account or a project.
2. A link into the app reaches `/login` (exact landing CTA targets were not re-clicked in a browser for this audit; the route exists).
3. Register or Google sign-in. `browserLocalPersistence`. `ensurePersonalWorkspace` creates `users/{uid}` with `plan: 'free'`, workspace `personal_{uid}`, and an owner member.
4. Redirect to `/app` (or the `from` path).
5. “New project” calls `createProject`, then navigates to `/app/{id}`.
6. `EditorPage` loads the record and posts it into the iframe. The iframe hides its own home and shows the editor.

**Where a brand-new cloud project can fail:** Firebase config missing (`ProtectedRoute` message), workspace transaction denied, or the iframe never posts `ready`.

### Manual graph workflow

Create block → drag → connect from ports → set type/status/owner/tags/notes in `Inspector` → optional module (selection → create module) → breadcrumbs to enter → Escape to exit → autosave.

Hosted autosave is real (`EditorPage.onSnapshot`). Standalone autosave is IndexedDB. Classification is optional text, not a required step.

### Mermaid workflow

Paste or type in `#mm-text` → `FB.parseMermaid` → `FB.reconcile` into the current graph → canvas renders → further canvas edits call `MM.syncFromGraph` so the textarea updates.

**Stops being Mermaid-complete** when the graph uses fields the serializer cannot round-trip cleanly (relationship types, annotation kinds, lock, 3D metadata). Unsupported lines are kept on `metadata.unsupported` and shown as partials. Non-flowchart diagrams stop at the header check.

### AI workflow

Select blocks, or enter a module, or leave selection empty (whole system, capped at 300 blocks in the prompt).

Choose Ask, Plan, or Build → type → `AI.run`.

- Hosted: `Gemini.ready` is true because `EXTERNAL_MODE` is set. `Bridge.aiRequest` → parent `httpsCallable('aiGateway')` → Gemini `gemini-2.5-flash` → text back. No streaming; the editor paints the full answer once.
- Standalone: if no key, `Sheets.adminSecurity` asks for one. Then the browser calls Google directly, with one retry on 429/5xx and SSE streaming for Ask.

Ask: chat only.  
Plan: proposal UI. Reality continues through Reject or Apply.  
Build: may skip the proposal when the op list is short and not destructive.  
Apply: auto version, then graph replace, undo toast.

**Reality stops** if `GEMINI_API_KEY` is unset (`aiGateway` releases the meter slot and returns “AI is not configured”), if the monthly allowance is exhausted (`resource-exhausted`), or if the model returns non-JSON. The graph is left unchanged on parse/validation failure.

The client does not special-case `AI_LIMIT_REACHED` into `UpgradeSheet`. The error string is shown in the AI sheet.

### Project persistence workflow

Edit → `Store` emits change → debounced 400ms `Bridge.send('snapshot')` → `EditorPage.onSnapshot` writes IndexedDB immediately and schedules `saveProjectRecord` at 800ms → Firestore transaction requires `revision == current` then sets `revision + 1`.

Reload: `getProject` prefers a pending local cache over the cloud doc, and flags `conflict` if revisions differ.

Sign-out does not wipe IndexedDB. Another user on the same browser is filtered by `ownerUid` in `cacheAll`. `getProject` throws if `ownerUid` mismatches.

### Versioning workflow

Change → optional ⌘S named version, or automatic snapshot before restore / AI apply → compare sheet diffs two snapshots via `FB.diff` → restore commits the snapshot back onto the live graph and keeps the current project identity.

Undo is not a version. Closing the tab drops the undo stack. Named versions travel inside `serializedState` in the cloud (they are not a separate Firestore subcollection).

### 3D workflow

Press D → download Three.js and Anime.js → WebGL renderer or a toast and stay in 2D → floors from `FB.depth` → click selects the same `UI.sel` as 2D → keys 1–4 switch flat / layers / impact / diff → double-click or Return is documented as “edit in 2D”.

Impact with nothing selected sets a message: “Select a block to raise its blast radius.” Diff uses compare/proposal state (`checkAutoDiff`).

Free plan can open this view. Idle orbit and the guided tour call `upgradePrompt` unless `threeDFull`. PNG export needs Pro. GLB needs Max.

### Billing workflow

Free is the default `users.plan` at workspace create.

Pro or Max:

1. `/plans` → if `trialUsed` is false, “Try … for 7 days” goes to `/plans/confirm` with `{tier}` in router state.
2. Confirm calls `startSubscription(tier, true)` then `/billing/pay`.
3. Pay loads `https://checkout.razorpay.com/v1/checkout.js` and opens Checkout with `subscription_id` and `keyId` returned by the function.
4. Checkout success navigates to `/billing/processing`, which **does not** grant the plan. It waits until `subscriptions/{uid}.status` is `authenticated` or `active`, then `retrySetup()` reloads the profile.
5. Webhook `subscription.authenticated` sets `users.plan` to the tier and `planStatus` to `trialing` or `active`.

Direct purchase (trial already used) goes to `/billing/pay` with `trial: false`.

**Current implementation state:** the code path is complete in-repo. It is not proven against a live Razorpay webhook in this audit. `RAZORPAY_TEST_VERIFICATION.md` exists as notes; it was not treated as evidence that production is done. `VITE_RAZORPAY_KEY_ID` is unused by `src/` (the publishable id is returned by the callable).

Cancel: Billing page calls `cancelSubscription`. If nothing has been charged, the function sets `plan: 'free'` immediately. If a period was paid, it asks Razorpay to cancel at cycle end and leaves the plan for the webhook. `handleCancelled` sets `plan: 'free'` whenever that event is applied. If Razorpay emits `subscription.cancelled` immediately even for end-of-cycle cancels, access would drop early. That timing was **not** verified against Razorpay. Mark it UNKNOWN until a test-mode event is captured.

---

# PART 5 — STATE ARCHITECTURE

There is no Zustand, Redux, or React reducer for the graph. React state is `useState` plus one context.

## Systems

| System | Where | What it holds | Lifetime |
|---|---|---|---|
| `AuthContext` | `user`, `profile`, `loading`, `error` | Firebase user + Firestore profile snapshot taken at sign-in | Until logout or `retrySetup` |
| Dashboard `useState` | `DashboardPage` | project list, menus, rename draft | page |
| Editor page refs | `EditorPage` | `projectRef`, `latestRef`, save timer, `stoppedRef` on conflict | page |
| `Store` | iframe | `graph`, `versions`, `undo`, `redo`, `viewports`, `memoryVersions`, `headVersionId` | iframe document |
| `UI` | iframe | `ctx` (module), `vp`, `sel`, `mode` (`live\|preview\|proposal\|compare`), `highlight`, `editMode` | ephemeral |
| `AI` | iframe | `mode`, `busy`, `proposal`, chat DOM | chat persisted; proposal ephemeral |
| `Canvas` caches | iframe | DOM maps, `sizeCache`, `edgeRoutes`, `GridIndex` | rebuilt on render |
| `Entitlements` | iframe | plan flags pushed by parent | until next `config` message |
| `fb.settings` | localStorage | theme, fonts, last standalone project, 3D prefs | survives reload |
| Firestore `users/{uid}` | cloud | plan, trial fields, email | source of plan |
| Firestore `projects/{id}` | cloud | `serializedState` string | source of hosted projects |
| IndexedDB `flowblocks-saas` | browser | pending and cached project docs | survives reload, not a new device |
| IndexedDB `flowblocks` | browser | standalone projects | not read in external mode |
| IndexedDB `flowblocks-memory` | browser | rich memory | local only |
| `postMessage` | parent ↔ iframe | load, snapshot, dirty, home, save-status, config, ai-request/response, upgrade-prompt | session |

## Canonical source

**GraphIR inside `Store.graph` is the live source while the editor is open.**

**Hosted durable source** is Firestore `projects/{id}.serializedState`, with IndexedDB `flowblocks-saas` as a write-ahead cache.

**Standalone durable source** is IndexedDB `flowblocks`.

**Plan source** is `users/{uid}.plan`, written by Admin SDK (webhook, cancel, or `adminSetUserPlan`). The client rules forbid the user from changing `plan`.

These disagree on purpose:

- React `profile` is a copy from sign-in time (plus `retrySetup`). It does not subscribe to `users/{uid}`. Billing can show a new subscription status (it listens to `subscriptions/{uid}`) while `profile.plan` is still old until refresh.
- Editor entitlements are whatever was posted in the last `config` message.
- `Entitlements` defaults are **Max-unlocked** until the parent posts config (`plan: 'max'` in the object literal). A standalone file is fully unlocked. A hosted iframe stays unlocked only until `ready` is answered. If config never arrives, the iframe would enforce Max limits. `LegacyFrame` posts config on `ready` and again when entitlements change.
- Integer limit fields on the Firestore project (`nodeCount`, `nodeEdgeCount`, `versionCount`) are a second encoding of the graph. Rules enforce those integers. They are not computed from `serializedState` inside the rules.
- Rich memory and chat are **not** inside GraphIR and **not** inside `serializedState`.

## Flow

```text
User edits canvas
   ↓
Canvas / Inspector / MM / AI.apply
   ↓
Store.commit or Store.begin/end
   ↓
Store.graph (GraphIR)
   ↓
Store.persist (400ms)
   ↓
EXTERNAL_MODE: postMessage snapshot
   ↓
EditorPage cachePut (IndexedDB flowblocks-saas) immediately
   ↓
saveProjectRecord (800ms) Firestore transaction
   ↓
projects/{id}.serializedState + revision + counts
```

Standalone skips the postMessage and calls `DB.put`.

## Persisted vs ephemeral vs derived

**Persisted with the project record:** graph, versions, headVersionId, viewports, memoryVersions (ids/items snapshot of rich memory metadata, not a full blob sync — `Memory.snapshotForProject`).

**Persisted locally only:** `fb.settings`, `fb.chat.*`, `fb.memory.*` facts, `flowblocks-memory` blobs/chunks, `flowblocks-security` vault, `fb.profile.{uid}` cache.

**Ephemeral:** selection, AI proposal mask, undo/redo, drag transaction, palette query, React form state.

**Derived:** Mermaid text, `FB.index` maps, 3D levels, minimap, analysis findings, entitlement booleans.

## Race and sync risks

1. **Revision conflict.** Two tabs or a failed retry: `ProjectConflictError` sets `stoppedRef` and stops cloud saves. Local cache still holds the edit. There is no merge UI.
2. **Debounce overlap.** `flush` sets `savingRef`. If a newer snapshot arrives mid-save, it writes the cache and schedules another flush. Unmount also calls `saveProjectRecord` without awaiting coordination with an in-flight flush.
3. **Profile staleness.** Plan changes do not push into an open editor until `profile` changes and `LegacyFrame` posts `config`.
4. **Counts vs JSON.** A client can upload a large graph with small `nodeCount` values. Rules will allow it. The honest editor computes counts in `projectCounts`.
5. **Project cap.** Only the “New project” button checks `canCreateProject`. Duplicate and file import do not. Rules do not count projects.
6. **iframe StrictMode.** React 19 `StrictMode` double-invokes effects in dev. `LegacyFrame` rebinds the message listener. Worth watching if `ready`/`load` double-fires in development.
7. **External vs standalone databases.** Same origin can contain both `flowblocks` and `flowblocks-saas` projects that are not the same list. The hosted dashboard never reads `flowblocks`.

---

# PART 6 — GRAPH DATA MODEL

IDs: `FB.uid(prefix)` → `` `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` ``. Prefixes in use: `prj`, `n`, `e`, `g`, `m`, `note`, `v`, `mem`, `msg`.

Firestore project ids are Firestore auto-ids (`doc(collection(db,'projects'))`), then written onto `graph.project.id`. They are not `FB.uid('prj')` when created by the React app.

### Node

From `FB.makeNode` plus fields the code assigns later. Optional means “not set by `makeNode`”; editors still persist them if present.

```js
Node {
  id: string,              // required
  mermaidId: string,       // '' until serialize/ensureMermaidIds
  label: string,           // required, default 'Block', AI cap 120 chars
  shape: string,           // default 'rect'; see SHAPES
  type: string,            // default ''
  status: string,          // '' | planned | in progress | done | blocked
  description: string,
  tags: string[],          // AI cap 12
  owner: string,
  x: number,               // NaN until placed
  y: number,
  scale: number,           // default 1
  parent: string | null,   // module id, not parent node id
  classes: string[],       // Mermaid class names
  style: string,           // raw Mermaid style text
  // optional, used when set:
  w, h,                    // resize
  align,                   // text alignment override
  fillColor,               // module appearance
  moduleRef,
  statusChangedAt,
  colorOverride            // not on the node typedef; edges have colorOverride
}
```

`parent` is the **module id** (`FBModule.id`), not the module’s node id. `FB.isDescendantOf` walks that.

### Edge

```js
Edge {
  id, source, target,          // node ids, required
  label: '',
  relationshipType: '',
  description: '',
  stroke: 'solid' | 'dotted' | 'thick' | 'invisible',
  head: 'arrow' | 'none' | 'circle' | 'cross',
  bidir: false,
  arrowStyle: 'auto' | 'curved' | 'straight',
  colorOverride?: string
}
```

### Group

```js
Group {
  id, name, mermaidId,
  nodeIds: string[],
  parentGroupId: string | null,  // nested subgraph
  parent: string | null,         // module id when the group lives inside a module
  color?: string,
  shadow?: boolean
}
```

Groups are membership sets. They do not move children by `node.parent`. Creating a module from nodes removes them from groups unless `keepGroups` is set.

### Module

```js
Module {
  id,                 // container id stored on node.parent
  nodeId,             // the block that represents the module on the parent canvas
  name,
  collapsed: boolean, // default true
  masterModuleId: null,
  linked: false,
  moduleVersion: 1,
  sourceModuleId: null | string,  // set when duplicating
  locked?: true       // omitted when unlocked
}
```

Nesting: a module node can itself have `parent` set to another module id, because `createModule` sets `parent: ctx` where `ctx` is the current module. `moveToModule` refuses cycles. There is no hard depth cap in `createModule`. `FB.modulePath` walks parents for breadcrumbs.

`linked` / `masterModuleId` are reserved. No UI sets a live link.

### Note (GraphIR annotation, not the Memory sidebar)

```js
Note {
  id, kind: 'note'|'decision'|'assumption'|'risk',
  title, body,
  targetType: 'node'|'edge'|'module'|'version'|'project',
  targetId: string | null,
  createdVersion: string,
  createdAt: number
}
```

### Version

```js
Version {
  id, parentVersionId, branch: 'main',
  timestamp, name, description,
  auto: boolean,
  snapshot: GraphIR
}
```

### Project record (editor)

```js
{
  id, name, updatedAt,
  graph: GraphIR,
  versions: Version[],
  headVersionId, viewports, memoryVersions,
  _skipVersionBlobs   // stripped before JSON persist; tells standalone DB to skip blob writes
}
```

`GraphIR.project`: `{ id, name, createdAt, updatedAt }`.  
`GraphIR.board`: `{ direction: 'LR'|'RL'|'TB'|'BT', arrowStyle }`.  
`GraphIR.metadata`: `{ classDefs, unsupported, schema: 2, layerColors?, view3dPrefs?, tourOrder? }`.

### Hosted Firestore project (wrapper, not GraphIR)

```js
{
  ownerUid, workspaceId, name,
  serializedState: string,   // JSON of the editor record
  revision: int,
  createdAt, updatedAt,      // server timestamps
  updatedAtMs: int,
  nodeCount, nodeEdgeCount, versionCount
}
```

Cache copies add `pending`, `pendingCreate`, `pendingDelete`, `conflict` (conflict is a return flag, not a stored schema field the rules allow).

### Workspace

```js
workspaces/{personal_uid} = { ownerUid, name: 'Personal workspace', kind: 'personal', createdAt, updatedAt }
members/{uid} = { uid, role: 'owner', createdAt }
users/{uid} = {
  uid, email, displayName, personalWorkspaceId, plan: 'free',
  createdAt, updatedAt,
  // later, Admin SDK only:
  planStatus, subscriptionId, trialUsed, trialPlan, trialStartedAt, trialEndsAt,
  pendingTier, pendingTrial, razorpayCustomerId
}
```

### AI proposal (not persisted)

```js
{ summary, operations: [{ op, args, reason }] }
```

Ops: `createNode`, `updateNode`, `renameNode`, `deleteNode`, `createEdge`, `updateEdge`, `deleteEdge`, `createGroup`, `createModule`, `moveNodeToModule`, `addNote`, `addDecision`, `addAssumption`, `addRisk`, `changeLayout`. Max 60 in `FB.validateProposal` (prompt text says 40).

### Rich memory item (separate DB)

```js
{ id, targetType, targetId, kind: 'text'|'link'|'image'|'pdf', title, body?, url?, mime?, size?, tags, createdAt, updatedAt }
```

Blobs stored under the same id in store `blobs`. Chunks: `{ id, memoryId, targetType, targetId, text, vector }`.

### Serialization

- Mermaid: `FB.serialize` / `FB.parseMermaid`. Modules and groups become `subgraph` blocks.
- JSON export: `IO.exportJSON` format `flowblocks.graphir` version 1.
- Complete backup: `flowblocks.complete_backup` (projects, chats, fact-memory, settings; optional API key from the standalone vault).
- Module bundle: `flowblocks.module_bundle`.
- Cloud: `JSON.stringify` of the editor record, byte cap 850,000 in the client, character cap 900,000 in rules.

---

# PART 7 — PERSISTENCE ARCHITECTURE

## localStorage

| Key | Data | Readers / writers |
|---|---|---|
| `fb.settings` | theme, model name, sidebar width/tab, `lastProject`, canvas/UI font, arrow style, magnetic flag, 3D atmosphere/orbit, `adminIdleMinutes` | `Settings` in the editor; `initTheme` in React |
| `fb.chat.{projectId}` | up to 50 messages | `ChatStore` |
| `fb.memory.global` | fact list, cap 30 | `MemoryStore` |
| `fb.memory.{projectId}` | per-project facts | `MemoryStore` |
| `fb.profile.{uid}` | last good workspace profile | `AuthContext` on success and on workspace failure |
| `fb.geminiKey` | legacy plaintext key | read only to migrate; `Security.clearLegacyPlaintextKey` removes it |

`sessionStorage['fb.geminiKey']` is the same legacy path.

## IndexedDB

| Database | Version | Stores | Who |
|---|---|---|---|
| `flowblocks-saas` | 1 | `projects` key `id` | React cache. Value is the Firestore-shaped doc plus pending flags |
| `flowblocks` | 2 | `projects`, `projectVersions` (key `projectId:versionId`, index `projectId`) | Standalone editor. Version snapshots split out of the project doc |
| `flowblocks-memory` | 1 | `manifest`, `blobs`, `chunks`, `summaries` | `Memory` |
| `flowblocks-security` | 1 | `vault`, `auditLog` | Standalone Gemini key |

All four fall back to in-memory `Map`s if IndexedDB fails. The editor toasts that work will last until the tab closes.

Hosted cloud save does **not** split versions into their own documents. The whole `versions[]` array, including snapshots, is inside `serializedState`. That is a different design from standalone `DB.slimRecord`.

## Firestore

| Collection | Fields (as written) | Owner | Client read | Client write | Rules | Indexes |
|---|---|---|---|---|---|---|
| `users/{uid}` | identity, plan, trial, Razorpay customer id | that uid | get self | create once as free; update email/displayName/updatedAt only | plan immutable from client | — |
| `workspaces/{personal_uid}` | owner, name, kind | uid | get if id matches or member | create personal only | no update/delete | — |
| `workspaces/{id}/members/{uid}` | uid, role owner | self | get self or workspace owner | create self as owner | no update/delete | — |
| `projects/{id}` | wrapper above | `ownerUid` | get own; list only personal workspace | create/update/delete own, revision +1, limits | `validProject` | list uses `workspaceId` equality (auto index) |
| `subscriptions/{uid}` | Razorpay ids, tier, trial, status, cycle times, amount | uid | get self | none | closed writes | — |
| `aiUsage/{uid}` | periodStart, periodEnd, count, updatedAt | uid | get self | none | metering function | — |
| `invoices/{razorpayInvoiceId}` | uid, amounts, pdf url, gstStatus, period | uid | get/list own | none | — | composite `uid` + `createdAt` desc |
| `webhookEvents/{id}` | type, receivedAt | server | none | none | — | — |
| `billingConfig/razorpayPlans` | `{pro: planId, max: planId}` | server | none | none | — | — |
| `adminAuth/{uid}` | TOTP secret, lockout | server | none | none | — | — |
| `adminSessions/{uid}` | verifiedAt, expiresAt | server | get self | none | — | — |
| `adminConfig/geminiKey` | metadata only, not the key | server | none | none | — | — |

No subcollection under `projects`. No Firebase Storage writes.

## What survives what

| | Reload | Sign-out | Other device |
|---|---|---|---|
| Hosted GraphIR | Yes, cloud or pending cache | Cache remains on disk; UI requires sign-in | Yes, if the cloud write succeeded |
| Pending offline edits | Yes | Still in `flowblocks-saas` for that uid | No, until synced |
| Undo stack | No | No | No |
| Standalone IndexedDB projects | Yes | Unaffected by Firebase sign-out | No |
| Rich memory, chat, fact memory | Yes, this browser | Yes | No |
| Gemini key vault | Yes | Unaffected | No |
| Settings / theme | Yes | Yes | No |
| Auth session | Yes (`browserLocalPersistence`) | Cleared | No |
| Plan | Yes, in Firestore | Account remains | Yes |

**Conflicts:** Firestore revision mismatch. Same-device offline edit vs another device’s newer revision. No CRDT. User is told to export the local copy.

**Size conflict:** client throws before upload above ~850 KB. Rules reject above 900,000 characters. Large version histories will hit this because snapshots are embedded.

---

# PART 8 — FIREBASE / BACKEND

## Initialization

`src/firebase/config.js` calls `initializeApp` with `VITE_FIREBASE_*` or hardcoded fallbacks for project `flowblockss` (api key, auth domain, app id, measurement id). `firebaseConfigured` is true whenever those four strings are non-empty, which they are even without a `.env`, because of the fallbacks.

Emulators connect only when `VITE_USE_FIREBASE_EMULATORS === 'true'`: Auth 9099, Firestore 8080, Functions 5001, on `location.hostname`. `firebase.json` also enables the Emulator UI on port 4000 and Hosting emulator 5000.

`.firebaserc` / `.firebaserc.example` point at the Firebase project alias. Hosting public directory is `dist`.

Functions: `initializeApp()` admin in `functions/index.js`. Region `us-central1`. Node 22.

## Environment

Client (public by design, but committed in source): `VITE_FIREBASE_*`, `VITE_USE_FIREBASE_EMULATORS`, `VITE_RAZORPAY_KEY_ID` (unused by app code).

Server secrets via `defineSecret`: `GEMINI_API_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. Local emulator file: `functions/.env.example` (empty placeholders).

## Functions

| Function | Trigger | Called by | Input | Output | Real? | Status |
|---|---|---|---|---|---|---|
| `serviceHealth` | callable | no UI | auth | `{ok, service, timestamp}` | yes, trivial | BACKEND ONLY |
| `aiGateway` | callable, secret, 90s | `LegacyFrame` | `{system, prompt, json, temperature, history}` | `{text, remaining, limit}` | yes, Gemini `gemini-2.5-flash` | WORKING if secret is set and deployed |
| `getUsage` | callable | no UI | auth | `{plan, limit, count, remaining}` | yes | BACKEND ONLY |
| `reserveAiRequest` / `releaseAiRequest` | internal | `aiGateway` | uid | reservation | yes | WORKING |
| `startSubscription` | callable, Razorpay secrets | `TrialConfirmPage`, `PaymentPage` | `{tier, trial}` | `{subscriptionId, keyId, tier, trial, startAt, reused}` | yes | WORKING if Razorpay secrets exist |
| `cancelSubscription` | callable | `BillingPage` | auth | `{cancelled, effectiveAt, cancelAtCycleEnd}` | yes | MOSTLY WORKING |
| `razorpayWebhook` | HTTPS POST | Razorpay | raw body + signature | `{received, duplicate}` | yes | depends on dashboard webhook + secret |
| `validateCoupon` | callable | no UI | `{code}` | `{valid:false, message}` | stub | MOCK |
| `recordInvoiceFromWebhook` | internal | webhook `invoice.paid` | invoice entity | writes `invoices` | yes, with field-name caveat | PARTIAL |
| `adminTotpStatus/Enroll/Verify/Reset` | callable | `AdminRoute` | code | session / otpauth URL | yes | WORKING |
| `adminLock` | callable | admin UI lock | auth | `{locked}` | yes | WORKING |
| `adminGetOverview` | callable | `AdminPage` | session | user counts, AI sum, key flag | yes | WORKING |
| `adminListUsers` | callable | `AdminPage` | search, cursor, pageSize | users | yes | WORKING; email prefix is case-sensitive |
| `adminSetUserPlan` | callable | `AdminPage` | `{uid, plan}` | `{ok}` | yes | PARTIAL vs billing |
| `adminGetGeminiKeyStatus` / `adminSetGeminiKey` | callable | `AdminPage` | key | status / `{redeployRequired:true}` | yes | PARTIAL until redeploy |

`functions/index.js` comment says “Modular future architecture exports”. The exports are the live functions, not placeholders, except `validateCoupon`.

### Webhook events handled

`subscription.authenticated` (grants plan, sets trial fields), `subscription.activated`, `subscription.charged`, `subscription.cancelled` (sets plan free), `subscription.halted` (sets plan free, keeps projects), `payment.failed` (writes `lastPaymentFailure` only), `invoice.paid` (invoice mirror).

Other event types are acked and ignored. Idempotency is `webhookEvents/{eventId}` plus `lastEventCreatedAt` ordering.

### Shell vs production

- Coupons: shell.
- GST: not calculated in code. Comment says Razorpay dashboard GSTIN must be set; otherwise `gstStatus: 'pending_gst_configuration'`.
- `billingConfig` gst document mentioned in a comment is not written by the code that was read.
- AI and billing are real implementations, inactive until secrets and Razorpay/Gemini dashboards are configured. This audit did not confirm they are deployed.

---

# PART 9 — AI ARCHITECTURE

1. **Provider / model:** Google Gemini only. Model string `gemini-2.5-flash` in `functions/ai.js`. Standalone `Settings` default is the same model; the user can change `fb.settings.model`. The gateway ignores the client model and always uses `gemini-2.5-flash`.
2. **Real or mock:** Real HTTP `generateContent` when a key exists. No mock model. Coupons are the only mocked callable, and they are not AI.
3. **Where calls happen:** `functions/ai.js` `fetch` to `generativelanguage.googleapis.com`. Standalone: `GeminiAdapter._fetch` in the browser.
4. **Keys:** Hosted: server secret `GEMINI_API_KEY`. The iframe is not given a key. Standalone: user key in the WebAuthn/passphrase vault (`flowblocks-security`), with a legacy plaintext migration path that deletes the plaintext key.
5. **Context:** `AI.context()` builds JSON: direction, blocks (id, label, type, status, description sliced to 200, tags, module name), connections, up to 40 annotations, module list. Selection expands to descendants and one-hop neighbors. Whole-system scope slices to 300 nodes.
6. **Graph info included:** labels and structure, not x/y, not full note bodies (title + kind + target only).
7. **Notes / memory:** GraphIR annotation titles yes. `MemoryStore` facts appended to the system prompt. RAG chunks from rich memory appended as “Relevant memory” with `[[id]]` citation tokens. CAG summary appended when a scope key exists (not for a specific selection).
8. **Scopes:** selection, current module, whole project. Mermaid panel has its own module vs project scope, separate from AI.
9. **Direct mutation:** Build can call `App.replaceGraph` without a confirmation click when ops ≤ 3 and none match `/^delete|createModule|moveNodeToModule/`.
10. **Proposal layer:** Plan always. Build when large or destructive. Per-op checkboxes. Invalid ops show “Skipped”.
11. **Usage tracking:** `aiUsage/{uid}` incremented before the Gemini call, decremented if Gemini fails or returns empty.
12. **Entitlement:** `aiLimitFor(plan)`: free 10, pro 100, max `null`. Period is the subscription `currentStart/currentEnd` for paid plans when `now < currentEnd`, otherwise calendar month UTC. `canUseAI` on the client is `true` for every plan; the cap is the count, not a boolean feature flag.
13. **Errors / retries:** Standalone retries once on 429 or 5xx, circuit-opens for 30s after 3 failures. Gateway maps 429 to `resource-exhausted` and does not retry. Iframe request times out at 90s (`Bridge.aiRequest`). Ask streaming exists only standalone; hosted Ask is one response passed to `onText` once.
14. **Prompts stored:** The user’s chat text is stored in `fb.chat.{projectId}` (local). The full JSON context is not stored as its own record. It is sent to Google.
15. **AI memory:** Two implementations. Fact list (`MemoryStore`) is simple and used. Rich memory + embeddings + summaries (`Memory`) is implemented locally and partially used (PDF/image text not extracted). Neither syncs to Firebase.

```text
AI dock (AI.run)
   → AI.context + MemoryStore.contextString
   → Memory.searchSimilar (RAG, may download transformers.js)
   → Memory.getSummary (CAG)
   → Gemini.generate / stream
        hosted: Bridge.aiRequest
              → LegacyFrame httpsCallable aiGateway
              → reserveAiRequest
              → Gemini REST
              → {text, remaining, limit} or releaseAiRequest
        standalone: fetch with user key, SSE for Ask
   → Ask: chat markdown
   → Plan/Build: GeminiAdapter.parseJSON
   → FB.validateProposal
   → FB.applyOps on a clone (preview) or immediate replaceGraph
   → AI.apply: Store.saveVersion (auto) then replace live graph
```

Missing or weak stages: no client-side allowance check before the call (server rejects), no upgrade sheet on limit, no streaming in hosted mode, no server-side storage of prompts, no cloud memory, gateway does not receive or check project id (any signed-in user can send any prompt text; metering is per uid, not per project).

---

# PART 10 — 3D SYSTEM

| Topic | Implementation |
|---|---|
| Library | Three.js 0.149.0 and Anime.js 4.5.0, injected as classic scripts on first enter. Not in `package.json` |
| Scene | `Scene`, groups for layers, frames, edges, nodes. Root rotated `-90°` on X so the 2D plane is the floor and depth is height |
| Camera | `PerspectiveCamera` FOV 34, near 0.05, far 2000. Orbit rig `{theta, phi, radius, tx, ty, tz}` |
| Renderer | `WebGLRenderer`, antialias, ACES filmic, pixel ratio capped at 2, shadows off by default |
| Geometry | Nodes as meshes; edges; instanced cone arrowheads; point-sprite particles for flow |
| Labels | HUD and sprite/canvas text paths inside `View3D` (theme colors from CSS variables) |
| Colors | Theme read from computed style; per-mode tint flat/layers/impact/diff; `metadata.layerColors` |
| Position | X/Y from `Canvas` positions. Z from `FB.depth`, never stored on the node |
| Layers | Up to 8. Key chosen from type, else group, else first tag, else flow rank |
| Interaction | Pointer orbit/pan, raycaster hover/select, keyboard orbit, shift-pan, +/- zoom |
| Blast radius | Mode `impact`, `IMPACT_HOPS = 3` |
| Version diff | Mode `diff`, fed by compare/proposal |
| Animation | Anime.js fly-in and lift; `prefers-reduced-motion` short-circuits |
| Resize | `ResizeObserver` on the host |
| Mobile | HUD key badges hidden ≤720px. Canvas `touch-action: none`. No separate mobile 3D layout |
| Performance | `LARGE = 400`, `HUGE = 800`: fewer lights, particles, fresnel, breathe, edge flow. Particle cap 220 / 640 / 900–1600 |
| Fallback | WebGL constructor failure → toast, stay in 2D. CDN failure → toast |

Real, not a demo: this is the editor view. The landing page has a separate, decorative SVG “3D” scene that does not use Three.js.

Free vs Pro: opening the view, modes, and selection work on Free. Orbit idle and guided tour check `threeDFull`. Snapshot and GLB check their own flags.

---

# PART 11 — UI SYSTEM

React components (all active unless noted):

| Component | Purpose | Parent | Children / notes | State |
|---|---|---|---|---|
| `App` | Router | `main.jsx` | pages | none |
| `AuthProvider` | Session | `App` | routes | user, profile, loading, error |
| `ProtectedRoute` / `AdminRoute` | Gates | routes | page or TOTP forms | admin phase, QR |
| `ErrorBoundary` | Render crash | `App` | — | — |
| `LandingPage` | Iframe | `/` | `LegacyFrame kind=landing` | — |
| `LoginPage` | Auth forms | `/login` | `Panel`, `Button`, `Logo` | mode, email, password, busy |
| `DashboardPage` | Projects | `/app` | cards, upgrade sheet | list, menus, delete confirm |
| `EditorPage` | Hosts IDE | `/app/:id` | `LegacyFrame`, `UpgradeSheet` | project, save status, AI usage, upgrade prompt |
| `LegacyFrame` | Bridge | landing, editor | iframe | loaded |
| `ShellPage` | Account | `/settings` | email, plan, support id | copy flag |
| `PlansPage` | Pricing | `/plans` | three cards | none beyond profile |
| `TrialConfirmPage` | Trial copy | `/plans/confirm` | — | busy, error |
| `PaymentPage` | Checkout | `/billing/pay` | — | subscription ids |
| `PaymentProcessingPage` | Wait for webhook | processing | spinner | slow/stuck timers |
| `PaymentSuccessPage` | Receipt copy | success | — | — |
| `BillingPage` | Plan, usage, invoices, cancel | `/billing` | — | sub, usage, invoices |
| `BillingErrorPage` | Error kinds | `/billing/error/:kind` | — | — |
| `AdminPage` | Overview, users, key | `/admin` | — | lists, key field |
| `UpgradeSheet` | Plan upsell | dashboard, editor | — | open from parent |
| `Button`, `Panel`, `Toolbar`, `Logo` | Shell chrome | pages | — | — |

`Toolbar` is the React shell bar (logo + links). It is not the editor toolbar.

## Editor UI map (inside the iframe)

```text
flowblocks.html
├ #home                         standalone project list (hidden in external mode)
└ #editor-shell
   ├ header.toolbar
   │   home, sidebar toggle, project name, search
   │   undo, redo, save version, compare, layout, magnet, edit size,
   │   groups→modules, 3D, export, help, settings, admin/security, inspector
   ├ aside#sidebar
   │   tabs: Structure | Mermaid | Modules | Versions | Memory | Chat
   │   #side-dyn (rendered by App.setSideTab)
   │   #mm-pane (Mermaid)
   ├ main#stage  (Canvas)
   │   grid, bulk canvas, world (frames, edges svg, nodes, labels)
   │   selection toolbar #ctxbar, hover card, breadcrumbs
   │   zoom + font controls, minimap, empty states
   │   #aidock
   │     #ai-sheet (chat or proposal)
   │     Ask | Plan | Build + #ai-input
   ├ aside#inspector            Inspector.render()
   ├ dialog#palette             Palette
   ├ dialog#sheet               Sheets (settings, import, versions, shortcuts, …)
   └ #toasts
```

Inspector, sidebar lists, context bar, and AI sheet are built with `h()` at runtime. They are not separate source files. They are active.

Responsive behavior of the editor is CSS in `flowblocks.html`, not React.

---

# PART 12 — KEYBOARD / COMMAND SYSTEM

Focus must be inside the iframe for these to fire. The parent React pages do not register this map.

| Action | Shortcut | UI path | Implementation | Status |
|---|---|---|---|---|
| Command palette | ⌘/Ctrl+K, or `/` when not typing | Search is ⌘F, not palette | `Palette.open` | WORKING |
| Search | ⌘/Ctrl+F | Search pill | `Palette.open(true)` | WORKING; pill hidden ≤900px |
| Focus AI | ⌘/Ctrl+J | Dock | `AI.focus` | WORKING |
| Save version | ⌘/Ctrl+S | Toolbar | `Sheets.saveVersion` | WORKING; browser save is prevented |
| Undo / redo | ⌘/Ctrl+Z, ⇧Z, ⌘/Ctrl+Y | Toolbar | `Store.doUndo/doRedo` | WORKING in `live` mode only |
| Duplicate | ⌘/Ctrl+D | Palette | `App.duplicateSelection` | WORKING |
| Select all | ⌘/Ctrl+A | — | `App.selectAll` | WORKING |
| Group | ⌘/Ctrl+G | Palette | `App.createGroup` | WORKING |
| Module from selection | ⌥+⌘/Ctrl+G | Palette | `App.createModule` | WORKING |
| Zoom in/out/reset | ⌘/Ctrl + = / - / 0 | Zoom cluster | `Canvas.zoomBy`, `setVp` | WORKING |
| 3D toggle | D | Toolbar | `View3D.toggle` | WORKING; also consumed inside 3D to exit |
| Fit | ⇧1 or `!` | Zoom fit | `Canvas.fit` | WORKING |
| Auto layout | ⇧A | Layout menu | `Canvas.autoLayout` | WORKING |
| Delete | Delete, Backspace | — | `App.deleteSelection` | WORKING |
| New block | N | — | `App.addBlockCenter` | WORKING |
| Quick-add from selection | Tab | — | `App.quickAdd` | WORKING |
| Rename | Enter | — | `App.startRename` | WORKING when stage focused |
| Edit/resize mode | E | Toolbar | `App.toggleEditMode` | In 3D, E only toasts “Resize works in 2D” |
| Font step | ⇧[ ⇧] | Font buttons | `App.stepFontSize` | WORKING |
| Magnetic toggle / run | M / ⇧M | Magnet button | `App.toggleMagnetic`, `runMagneticRepulsion` | WORKING |
| Scale selection | [ ] 0 | Palette | `App.scaleSelection` | WORKING |
| Nudge | Arrows, shift = larger | — | `App.nudge` | WORKING |
| Pan | Space (hold) or wheel | — | `Canvas.spaceDown` | WORKING |
| Escape | — | — | close menu, exit edit, close AI, exit preview, clear selection, exit module | WORKING |
| 3D modes | 1 2 3 4 while 3D | Palette + HUD | `View3D.setMode` | WORKING |
| 3D motion | P while 3D | Palette | `View3D.toggleMotion` | WORKING |
| 3D fit | ⇧1 while 3D | — | `View3D.fit` | WORKING |
| New project from standalone home | ⌘/Ctrl+K | Home | `Sheets.newProject` | LEGACY path |

Palette also exposes layout algorithms, stress demos, alignment, exports, and AI quick actions with no extra shortcut. Context menus (`Menu.open`) cover layout, export, and canvas node actions.

**Conflicts:** `D` is 3D toggle and, inside 3D, the exit path (`View3D.onKey` runs first). `0` is scale-reset when nodes are selected, and ⌘0 is zoom reset. `[` / `]` scale selection; with shift they change font. `/` opens the palette, so it cannot be typed on the canvas. `⌘S` does not download a file; it opens save-version. Standalone home steals ⌘K for new project.

**Undocumented relative to the shortcuts sheet:** the sheet is generated in `Sheets.shortcuts` (around line 10900). Palette-only commands (stress tests, swimlanes, GLB, admin security) are not all in that sheet. 3D keys are in the sheet as a short list.

---

# PART 13 — RESPONSIVE / MOBILE

Editor CSS (`flowblocks.html`):

- **≤1180px:** narrower sidebar/inspector, toolbar labels hidden, search pill 150px.
- **≤900px:** sidebar and inspector become `position: absolute` overlays. Minimap `display: none`. Search pill `display: none`. AI dock nearly full width.
- **≤720px:** 3D info panel moves down; HUD kbd hints hidden.

`.sidebar.collapsed-sm` and `.inspector.collapsed-sm` set `display: none`, but **nothing in JS adds `collapsed-sm`**. At ≤900px both panels stay open as overlays on top of the canvas. That is the main narrow-width risk.

React shell:

- `shell.css` breakpoint **680px**.
- `subscription.css` breakpoint **820px** (plan cards).

No dedicated mobile editor route. Touch uses the same pointer events as mouse (`pointerdown` on the stage). 3D sets `touch-action: none`. There is no pinch-zoom handler separate from wheel. Wheel-to-zoom on mobile browsers is unreliable.

Landing page has its own breakpoints (including a 900px check in the hand-off scene). It is a long scroll page, not the editor.

Risky widths: 900px and below (canvas covered by sidebars, no minimap, no visible search). Toolbar icon density at 1180px. AI dock vs keyboard on a phone. 3D HUD wrapping.

---

# PART 14 — FEATURE STATUS MATRIX

| System | Exists | Works | Production-ready | Needs fix | Priority |
|---|---:|---:|---:|---|---|
| Graph editing (2D) | YES | YES | PARTIAL | Phone layout; plan-limit honesty | P1 |
| Mermaid import/export | YES | YES | PARTIAL | Flowchart-only; round-trip gaps | P2 |
| Modules | YES | YES | PARTIAL | Linked-module fields unused | P3 |
| Metadata / notes | YES | YES | YES | — | P3 |
| Rich memory + RAG | YES | PARTIAL | NO | Local only; PDF text missing; CDN model | P2 |
| 3D | YES | YES | PARTIAL | CDN dependency; Free vs “preview” is only orbit/tour | P2 |
| AI Ask/Plan/Build | YES | YES | PARTIAL | Secret must be deployed; no hosted streaming; limit UX | P0 |
| Versions | YES | YES | PARTIAL | Embedded in one Firestore doc; size cap | P1 |
| Projects dashboard | YES | YES | PARTIAL | Free cap bypass | P1 |
| Auth | YES | YES | PARTIAL | Hardcoded Firebase fallback config | P1 |
| Personal workspace | YES | YES | YES | No teams, by design of the rules | P3 |
| Cloud sync | YES | PARTIAL | NO | Conflicts have no merge; profile plan can lag | P0 |
| Plans / entitlements | YES | PARTIAL | NO | Project count client-only; counts not verified against JSON | P0 |
| Razorpay billing | YES | UNKNOWN | NO | Needs live webhook proof; cancel timing | P0 |
| Invoices / GST | YES | PARTIAL | NO | Field names unverified; GST not configured in code | P1 |
| Coupons | YES | NO | NO | Stub | P3 |
| Admin | YES | YES | PARTIAL | Single email in source; plan override ignores Razorpay | P1 |
| Landing | YES | YES | PARTIAL | Demo prompt is not the user’s graph | P3 |
| Tests | YES | PARTIAL | NO | Rules tests not in CI | P1 |
| Mobile editor | PARTIAL | NO | NO | Overlays | P1 |

---

# PART 15 — HIDDEN / FORGOTTEN FEATURES

## Hidden or forgotten features

| Feature | What it does | Location | Recoverable | Worth keeping |
|---|---|---|---|---|
| Standalone local IDE | Full editor with no account | Open `flowblocks.html` directly | Yes, still boots | Yes, as offline mode; do not let cloud work delete it blindly |
| In-editor project home | Local project grid | `Home`, `#home` | Only when not `?external=1` | Yes for standalone |
| Gemini key vault | Passphrase + optional WebAuthn PRF | `Security`, `#btn-admin-security` | Yes standalone | Only for standalone. Hosted AI must not revive client keys |
| Fact memory slash commands | Remember/forget | `AI._handleSlashCommand` | Already in the dock, easy to miss | Yes |
| Rich memory sidebar | Notes, links, files, RAG | tab Memory | Yes | Yes, but it is local-only |
| Layout algorithm menu | 8 algorithms via palette | `Palette.commands` | Yes | Yes |
| Stress demos | Generate up to 10k blocks | Palette | Yes | Dev only; dangerous on a real project |
| Module bundle import/export | Portable subgraph + memory | `IO.exportModuleBundle` | Yes; export gated | Yes |
| Complete backup | All local projects + chats + facts | Settings sheet and export menu | Settings path can include API key if unlocked | Yes; key checkbox should stay off in hosted mode |
| 3D tour order | `metadata.tourOrder` | `View3D` tour | Yes | Yes with Pro gate |
| `FB.analyze` | Local lint | called from structure/AI context | Yes | Yes |
| Landing prompt builder | Copies a sample prompt for other AIs | `landingpage.html` `promptParts` | Yes | Marketing demo; do not describe it as export-from-project |
| `getUsage`, `serviceHealth` | Callables | `functions/` | Yes | Optional; UI uses snapshots instead |
| `validateCoupon` | Always invalid | `functions/coupons.js` | Not a feature yet | Do not show in UI |
| `collapsed-sm` CSS | Would hide sidebars | CSS only | Dead class | Wire it up or delete later |
| Linked module fields | `masterModuleId`, `linked` | GraphIR | Schema only | Do not build on it until a real design exists |
| Admin idle minutes | Setting default 10, used by key-vault lock timer | `Settings._d.adminIdleMinutes` | Standalone vault | Easy to confuse with `/admin` |
| Firebase Analytics | App init only | `config.js` | No events | Low value until events exist |
| Storage bucket | In config | unused SDK | No | Ignore until a feature needs blobs in the cloud |
| `MIGRATION.md` claim “Firebase does not exist yet” | Historical | `MIGRATION.md` | Document is wrong now | Keep as history, do not follow it |
| Root `landingpage.html` vs `public/legacy/landingpage.html` | 186,328 vs 186,341 bytes, different hashes | both | Hosted file is `public/legacy` | Treat public copy as the one Routing serves |

---

# PART 16 — DUPLICATION / LEGACY

| Capability | Implementation A | Implementation B | Current winner | Recommendation |
|---|---|---|---|---|
| Editor | `flowblocks.html` | `public/legacy/flowblocks.html` | Same bytes today | One file should be the source; the other a copy step. They can drift (landing already did) |
| Landing | `landingpage.html` | `public/legacy/landingpage.html` | Public copy is what `/` iframes | Diff them before the next landing edit |
| Project database | `DB` / IndexedDB `flowblocks` | `projectService` / `flowblocks-saas` + Firestore | Hosted: B. Standalone: A | Do not merge blindly; external mode is the fence |
| Project home UI | `DashboardPage` | `Home` in the HTML | Hosted: Dashboard. Button posts `home` | Keep Home for standalone |
| AI transport | `GeminiAdapter._fetch` | `aiGateway` | Hosted: gateway. Standalone: fetch | Keep both; gateway must stay the only hosted path |
| Plan tables | `src/features/entitlements.js` | `functions/plans.js` | Server for AI counts; rules duplicate numbers again (100, 6000, 7) | One module, generated or tested for equality |
| Entitlement checks | `Store.commit` / export gates | `firestore.rules` `withinNodeLimit` | Rules are authoritative for cloud writes; client is UX | Rules should not trust client counts |
| Theme | `Settings.applyTheme` | `initTheme` | Both, shared key | Fine |
| Auth “admin” | Editor `Security` vault (local key) | `/admin` TOTP | Unrelated systems, similar names | Rename in UI copy later so users do not confuse them |
| Memory | `MemoryStore` facts | `Memory` IndexedDB | Both feed AI differently | Document as two products living together |
| 3D | `View3D` | Landing SVG scenes | Editor vs marketing | Do not “unify” |
| Save status | `#save-state` in editor | `document.title` via `save-status` message | External mode writes the title, not a cloud widget in React | Easy to miss |
| Build output | `dist/` | source | Generated | Do not edit `dist/` |

Nothing above was deleted.

---

# PART 17 — DEAD CODE / ORPHANS

## MAY STILL BE IMPORTANT

- `Home`, `DB`, `Security`, standalone `boot()` branch. Required for opening the file directly.
- `GeminiAdapter` direct fetch. Required for standalone.
- `masterModuleId` / `linked`. Unused behavior, but persisted shape. Removing them changes old files.
- `getUsage`, `serviceHealth`. No UI, useful for ops.
- `metadata.unsupported`, classDefs, style strings. Parser fidelity.
- Stress generators. Support scripts and manual scale tests.
- `functions/coupons.js`. A stub, but it is exported. Removing it is a deploy change, not dead in the sense of unreferenced: `index.js` exports it.
- Root `landingpage.html`. Not served, but it is the editable twin that already drifted.

## SAFE TO REMOVE LATER (only after a deliberate pass)

- `collapsed-sm` rules if you are not going to toggle that class.
- `VITE_RAZORPAY_KEY_ID` plumbing in CI if the client never reads it. Confirm no future page expects it.
- Firebase Storage config fields if Storage will not be used.
- Stale sentences in `MIGRATION.md`, `AGENTS.md`, and `.agents/memory/state.md` that say billing is a placeholder or Firebase is absent. Those are docs, not runtime.
- `dist/` as a committed artifact if Hosting always builds in CI. It is present in the working tree.

Do not treat “no React import” as dead. The editor is one file and does not use ES module imports for its own namespaces.

---

# PART 18 — TEST COVERAGE

| System | Tests exist | Type | Confidence |
|---|---|---|---|
| Clone / mutation proxies | `test-clone.mjs` | extracts `FB` from the HTML and runs asserts | Medium for the clone bug class |
| Layout engine | `test-layout.mjs` | extracts `LAYOUT-ENGINE` markers | Medium for layout only |
| Index, stress generator, history helpers | `test-scale.mjs` | extracts part of the script | Low–medium |
| Firestore rules | `tests/firestore.rules.test.mjs` | `@firebase/rules-unit-testing` | Medium **if** the emulator is running. Covers owner isolation, revision, node/version limits, billing collections closed to clients |
| CI | `.github/workflows/ci.yml` | runs the three node scripts + `vite build` | Does **not** run rules tests |
| AI | none | — | None |
| Billing / webhooks | none in repo | — | None |
| React UI / editor UI | none | — | None |
| Mermaid parser | none found | — | None |
| E2E | none | — | None |
| `npm test` | `test:rules` | expects Firestore emulator already on 8080 | Easy to fail locally |

Critical systems with no automated tests: AI gateway, metering concurrency (logic exists, no test), Razorpay signature and plan grant, iframe bridge, Mermaid reconcile, cloud conflict behavior, entitlement bypass via `nodeCount`.

---

# PART 19 — SECURITY / PRIVACY

| Issue | Severity | Evidence |
|---|---|---|
| Firestore rules trust `nodeCount`, `nodeEdgeCount`, and `versionCount` instead of parsing `serializedState` | HIGH | A modified client can store a large graph under a Free plan. The honest app does not do this. `withinNodeLimit` in `firestore.rules` |
| Free project cap is not in rules, and duplicate/import skip the UI check | HIGH | `canCreateProject` only in `DashboardPage.addProject` |
| Firebase web config hardcoded as fallback in `src/firebase/config.js`, `.env.example`, and CI | MEDIUM | Web API keys are public, but they should be restricted by Google Cloud to the real domains. They are also in git history via workflows |
| Razorpay **live** key id committed as a CI fallback in `.github/workflows/deploy.yml` | MEDIUM | Publishable id, not the secret. Unused by `src/`. Still identifies the live merchant. Secret must never be in `VITE_*` |
| Admin email hardcoded | MEDIUM | `dozschizo@gmail.com` in `functions/admin.js` and `AdminRoute.jsx`. Server also requires `email_verified`. TOTP is real. A stolen Google account plus a stolen authenticator is the break path |
| `adminSetUserPlan` can grant Pro/Max with no payment | MEDIUM | Intended for comps. It does not touch Razorpay, so billing state and `users.plan` can diverge |
| Standalone complete backup can embed the Gemini key | MEDIUM | Settings checkbox `includeKeyInBackup` → `IO.exportCompleteJSON(true)` |
| Hosted AI sends graph text and memory excerpts to Google | MEDIUM | By design. No server-side redaction. History last 6 turns. Prompts are not stored server-side |
| `renderMarkdown` | LOW | Runs `esc()` before inserting tags, then allows only `code`, `b`, `i`, and citation buttons. Citation id is `[\w-]+` after escape. Not a raw HTML sink for model text |
| `h(..., {html})` | LOW | Used for icons and a few trusted strings. Labels go through `esc` in most UI paths. A full XSS pass of every `innerHTML` site was not line-audited |
| Workspace isolation | LOW for the current model | Projects require `ownerUid == auth.uid` and membership. There is no shared workspace to isolate. List queries must use `personal_{uid}` |
| Client cannot write `users.plan`, subscriptions, aiUsage, invoices, webhook ledger, admin secrets | GOOD | Rules + tests |
| Webhook HMAC | GOOD in code | Raw body, SHA-256, `timingSafeEqual`. Returns 400 on bad signature, 501 if secret missing, 500 so Razorpay retries |
| AI meter | GOOD in code | Transaction increments before the call |
| Analytics | LOW | `getAnalytics` with measurement id. No custom event payload of graph content found |
| Logging | LOW | `FB.log` JSON to console. Gemini errors log message strings, not the full prompt in the gateway (the prompt is in the request body to Google only) |

`users.plan` is the entitlement authority. The browser cannot set it. That part is solid. The size limits that sit on top of it are not solid against a hostile client.

---

# PART 20 — PERFORMANCE

| Hotspot | What the code does |
|---|---|
| 2D rendering | Reuses DOM nodes (`Canvas.els`). Text width cache (cap 8000). Node size cache (cap 4000). `FB.GridIndex` for hits and culling. Bulk canvas layer for far/zoomed-out drawing |
| Huge diagrams | Layout worker (`FB.LayoutJob`). History collapses to full snapshots when an op list is large (`>1800` ops or ~350 KB) or every `FB.CHECKPOINT_EVERY` large commits. Undo cap 150 entries. Cycle detection in `FB.analyze` skipped at ≥2000 nodes |
| Mermaid | Full reparse on edit (debounced in `MM`). Reconcile clones the graph |
| 3D | Lazy load. Degrades lights/particles above 400 and 800 objects. Comment in `View3D` says 2D 10k benchmarks do not apply to 3D |
| Autosave | 400ms editor debounce + 800ms cloud debounce. Each cloud write sends the **entire** record including version snapshots |
| Firestore | One document per project. 1 MB document limit sits above the 850 KB client guard. Version-heavy projects will fail saves |
| AI context | `JSON.stringify` of up to 300 nodes plus RAG embed of memory (first use downloads a model) |
| Embeddings | First RAG use imports transformers.js from jsDelivr and runs `all-MiniLM` in the browser |

Optimizations that exist: worker layout, grid index, DOM reuse, 3D LOD-style caps, version blob split **only** in standalone IndexedDB, AI history capped at 50 messages and 6 turns sent.

---

# PART 21 — TECHNICAL DEBT

| Debt | Why it exists | Impact | Risk | Difficulty | Pri |
|---|---|---|---|---|---|
| IDE is a 13k-line HTML file iframed by React | Migration kept behavior by not rewriting the canvas | Two runtimes, postMessage, duplicated concepts | P0 for change-safety, not for users | Hard | P1 |
| Two project databases | Standalone had to keep working | Users can have invisible local projects | Medium | Medium | P1 |
| Plan numbers copied in three places | Client, functions, rules | Drift | High if one side changes | Easy to add a test; annoying to share code | P1 |
| Rules trust counts | Rules cannot parse a 900 KB string cheaply | Limit bypass | High | Medium (hash or server-side validate in a function) | P0 |
| Project cap only in one button | Dashboard check added in UI | Free users can exceed 3 projects | High | Easy | P0 |
| Versions inside the cloud document | Fastest way to sync `Store.record()` | Size ceiling, slow writes | High on real use | Medium | P1 |
| No conflict merge | Revision compare only | User stuck exporting | Medium | Hard | P1 |
| Profile not live | One-shot transaction read | Stale plan in the editor | Medium | Easy (listener) | P1 |
| `public/legacy` copies | Vite serves `public/` | Landing already drifted | Medium | Easy (copy script) | P1 |
| Hosted AI not streaming | Callable cannot SSE | Ask feels slower | Low | Medium | P2 |
| RAG from a CDN | Matched the lazy-Three pattern | Privacy, offline, supply chain | Medium | Medium | P2 |
| Admin email in source | Single-operator beta | Account is public | Medium | Easy to move to a secret/claim | P2 |
| Stale docs (`MIGRATION.md`, `AGENTS.md`) | Written before Firebase landed | Agents and humans will “fix” the wrong system | High for future edits | Easy | P1 |
| CI skips rules tests | Emulator not wired in the workflow | Rules can break silently | High | Easy | P1 |
| `collapsed-sm` never toggled | CSS prepared, JS not | Narrow screens | Medium | Easy | P1 |
| Coupon stub exported | Placeholder left in `index.js` | Confusing | Low | Easy | P3 |
| `adminSetUserPlan` vs Razorpay | Comp accounts | Plan and subscription diverge | Medium | Medium | P2 |

---

# PART 22 — WHAT IS ACTUALLY SHIPPABLE TODAY

Conservative. “Shippable” means a signed-in user can do it without being lied to, assuming Firebase Auth and Firestore rules are deployed. AI and payments additionally assume secrets and dashboards that this audit did not call.

## Ready now

- Sign up, Google sign-in, password reset, sign out, route guards.
- Personal workspace bootstrap.
- Create, open, rename, delete a project when online.
- Editor: blocks, connections, shapes, inspector metadata, modules, groups, Mermaid flowchart sync, undo, named versions, local analysis, command palette, exports of Mermaid/SVG/PNG/GraphIR JSON.
- Offline cache of a project that was already opened, with “sync pending”, for the same browser.
- Firestore rules that stop a client from writing its own plan, subscription, or AI counter.
- Admin TOTP wall in front of `/admin` (the email is still a single hardcoded operator).

## Beta only

- AI Ask / Plan / Build through `aiGateway` (depends on secret, quota, and Gemini).
- 3D view (depends on jsDelivr and WebGL).
- Razorpay trial and subscription (depends on secrets, webhook URL, and a verified test payment).
- Invoices list (depends on `invoice.paid` shape).
- Rich memory and RAG (local, heavy, incomplete for files).
- Duplicate project and JSON import (they ignore the Free project cap).
- Conflict handling (data is kept, recovery is “export”).
- Admin plan override and Gemini key form (redeploy caveat).

## Do not expose yet

- Coupons.
- Any claim that memory, chat, or the Gemini vault syncs across devices.
- Any claim that Free “3 projects” and “100 blocks” hold against a modified client, or that duplicate/import honor the project cap.
- Team workspaces, roles, invites.
- Linked/master modules.
- Landing prompt builder as if it exported the user’s real system.
- GST amounts, until one real `invoice.paid` payload has been checked (the code says this itself).
- `MIGRATION.md` as an operator guide.

---

# PART 23 — MISSING SYSTEMS

Gaps required to make **existing** systems dependable. Not a feature wishlist.

### Required before public beta

- Prove `aiGateway` in the deployed project: secret present, a real Ask returns text, a limit refusal returns `AI_LIMIT_REACHED`.
- Prove Razorpay test mode: subscription create, webhook signature, `users.plan` flips, processing page advances, cancel does what the UI copy says.
- Enforce the Free project cap on the server (or stop advertising it).
- Make duplicate and import use the same cap as “New project”.
- Surface cloud conflict in a way that is not only a toast: reload cloud vs keep local vs export.
- Refresh `profile.plan` when `users/{uid}` changes so an open editor does not keep old limits.
- Put `firestore.rules` tests in CI.
- Decide which copy of `landingpage.html` is canonical and make them match.
- Narrow-screen editor: actually collapse the sidebars.
- Tell users that chat and memory stay on the device.

### Required before paid launch

- Webhook and plan grant tested on the live Razorpay account, including the day-8 trial charge and `subscription.halted`.
- Stop trusting client `nodeCount` / `versionCount` (Cloud Function validation or a hash the rules can check).
- Move version snapshots out of the single project document, or the size cap will hit paying users first.
- Invoice PDF fields confirmed; GST dashboard state reflected honestly.
- `adminSetUserPlan` should record that the grant is a comp, and should not fight an active Razorpay subscription silently.
- Remove the live Razorpay key id from the workflow fallback.
- Restrict the Firebase web API key to production domains.
- Rate-limit `aiGateway` beyond the monthly counter (payload size, abuse).

### Later

- Teams (rules currently forbid them).
- Cloud memory.
- Coupons, only if you still want them; the function is a stub.
- Streaming AI.
- A real module-link model, or delete the unused fields in a migration.
- Rewriting the canvas in React. Not required for dependability.

---

# PART 24 — PRODUCT CAPABILITY MAP

```text
FLOWBLOCKS
│
├ Workspace
│   └ One personal workspace per account, created at first sign-in
│     Owner-only member record. No invites
│
├ Projects
│   ├ Dashboard: create, open, rename, duplicate, delete, import GraphIR JSON
│   ├ Thumbnails drawn from node x/y
│   └ Standalone browser projects (separate, local)
│
├ Graph
│   ├ Blocks with shape, position, size, scale
│   ├ Connections with labels, stroke, arrowheads, two-way flag, relationship type
│   ├ Groups (including nested subgraphs from Mermaid)
│   └ Multi-select, marquee, drag, reconnect, undo
│
├ Mermaid
│   ├ Import and export flowchart/graph
│   ├ Live textarea with module or whole-project scope
│   └ Error lines for syntax it cannot read
│
├ Structure
│   ├ Auto layout (several algorithms, including a worker)
│   ├ Magnetic spacing
│   ├ Local structural findings (orphans, cycles, hubs, …)
│   └ Direction LR/RL/TB/BT
│
├ Modules
│   ├ Create from selection, enter, breadcrumbs, exit
│   ├ Nesting via parent module id
│   ├ Lock
│   └ Convert groups into modules
│
├ Metadata
│   ├ Type, status, owner, tags, description
│   └ Annotations: note, decision, assumption, risk
│
├ Memory
│   ├ Short facts (global and per project) remembered by slash commands
│   └ Longer notes, links, images, PDFs on this device, with local search
│       Similarity search downloads a small model the first time
│
├ 3D
│   ├ Same graph, height from type, flow, blast radius, or diff
│   ├ Orbit, select, tour, atmosphere
│   └ PNG snapshot (Pro) and GLB file (Max)
│
├ AI
│   ├ Ask (no edits), Plan (preview), Build (small edits or preview)
│   ├ Explain, find problems, generate a first flowchart
│   └ Hosted calls go through your server; the browser does not hold the Gemini key
│
├ Versions
│   ├ Named snapshots and automatic recovery snapshots
│   ├ Compare and restore
│   └ Undo is separate and dies when the tab closes
│
├ Persistence
│   ├ This browser first, then your account
│   ├ Reload works
│   └ Two devices can conflict; the app stops and asks you to export
│
├ Auth
│   └ Email, Google, password reset
│
├ Plans
│   ├ Free, Pro (₹99), Max (₹999)
│   └ Limits for AI calls, named versions, and graph size
│       Project-count limit is only on the New Project button
│
├ Billing
│   ├ Razorpay subscription, 7-day trial, cancel, invoice list
│   └ Plan turns on when Razorpay’s webhook arrives, not when the card form says success
│
├ Integrations
│   ├ Gemini
│   ├ Razorpay
│   ├ Google sign-in
│   └ A landing-page prompt you can copy into Claude, Codex, or Cursor
│       (sample architecture, not your project)
│
└ Operations
    ├ Admin page: user counts, comp a plan, rotate the Gemini key
    └ Firebase Hosting, Firestore, Functions
```

---

# PART 25 — SYSTEM ARCHITECTURE DIAGRAM

### 1. Application

```mermaid
flowchart LR
  Browser[Browser]
  SPA[React SPA src/]
  Landing[landing iframe]
  Editor[flowblocks.html iframe]
  Auth[Firebase Auth]
  FS[(Firestore)]
  Fn[Cloud Functions]
  Gem[Gemini API]
  Rz[Razorpay]

  Browser --> SPA
  SPA --> Landing
  SPA --> Editor
  SPA --> Auth
  SPA --> FS
  Editor -->|postMessage snapshot| SPA
  SPA -->|postMessage load and config| Editor
  Editor -->|ai-request| SPA
  SPA -->|aiGateway| Fn
  Fn --> Gem
  Fn --> FS
  SPA -->|startSubscription| Fn
  Fn --> Rz
  Rz -->|webhook| Fn
```

### 2. Editor UI

```mermaid
flowchart TB
  Shell[editor-shell]
  TB[toolbar]
  Side[sidebar tabs]
  Stage[Canvas stage]
  Insp[Inspector]
  Dock[AI dock]
  Pal[Palette dialog]
  Sheet[Sheets dialog]
  V3[View3D host]

  Shell --> TB
  Shell --> Side
  Shell --> Stage
  Shell --> Insp
  Stage --> Dock
  Stage --> V3
  Shell --> Pal
  Shell --> Sheet
```

### 3. Project state

```mermaid
flowchart TD
  Edit[Canvas or Mermaid or AI apply]
  Commit[Store.commit]
  Graph[Store.graph GraphIR]
  Persist[Store.persist]
  Msg[postMessage snapshot]
  Cache[(IndexedDB flowblocks-saas)]
  Cloud[(Firestore projects)]

  Edit --> Commit --> Graph --> Persist --> Msg --> Cache --> Cloud
```

### 4. Persistence

```mermaid
flowchart TD
  subgraph localOnly [This browser only]
    Set[fb.settings]
    Chat[fb.chat]
    Facts[fb.memory facts]
    Mem[(flowblocks-memory)]
    Vault[(flowblocks-security)]
    Solo[(IndexedDB flowblocks)]
  end
  subgraph hosted [Account]
    SaaS[(flowblocks-saas cache)]
    FS[(Firestore projects and users)]
  end
  EditorStandalone[Standalone boot] --> Solo
  EditorHosted[external=1 boot] --> SaaS --> FS
  EditorHosted --> Chat
  EditorHosted --> Mem
```

### 5. AI

```mermaid
flowchart TD
  Dock[AI.run]
  Ctx[AI.context plus memory]
  G[GeminiAdapter]
  Bridge[Bridge.aiRequest]
  Parent[LegacyFrame]
  GW[aiGateway]
  Meter[reserveAiRequest]
  API[Gemini generateContent]
  Parse[parseJSON and validateProposal]
  Prev[Proposal preview]
  Apply[replaceGraph]

  Dock --> Ctx --> G
  G -->|hosted| Bridge --> Parent --> GW --> Meter --> API
  G -->|standalone key| API
  API --> Parse --> Prev --> Apply
```

### 6. Firebase

```mermaid
flowchart TB
  Host[Hosting dist SPA]
  Auth[Auth]
  FS[Firestore]
  Fn[Functions us-central1]
  SM[Secret Manager]

  Host --> Auth
  Host --> FS
  Host --> Fn
  Fn --> FS
  Fn --> SM
  Rz[Razorpay] --> Fn
```

### 7. User → workspace → project

```mermaid
flowchart TD
  User[Auth uid]
  Udoc[users/uid plan]
  Ws[workspaces/personal_uid]
  Mem[members/uid role owner]
  Proj[projects/id ownerUid workspaceId serializedState]

  User --> Udoc
  User --> Ws --> Mem
  Ws --> Proj
  Udoc -.->|plan read by rules and aiGateway| Proj
```

---

# PART 26 — TOP 20 MOST IMPORTANT FILES

Read in this order:

| # | File | Why | Read first | Depends on |
|---|---|---|---|---|
| 1 | `src/app/App.jsx` | Every URL | the route table | pages |
| 2 | `src/components/LegacyFrame.jsx` | The contract between React and the IDE | `receive` / `post` | `aiGateway` |
| 3 | `flowblocks.html` `boot()` and `Bridge` | How the IDE starts and how external mode differs | lines ~4846–4886 and ~12967–13074 | Store, Home |
| 4 | `flowblocks.html` typedefs + `FB.emptyGraph` / `makeNode` / `makeEdge` | The data model | ~1294–1497 | — |
| 5 | `FB.mut` and `FB.applyOp` | What edits and AI are allowed to do | ~2579–3675 | GraphIR |
| 6 | `Store` | Undo, versions, persist fork | ~5006–5211 | DB, Bridge, Entitlements |
| 7 | `Canvas` (init and pointer handlers) | Direct manipulation | ~5256 and ~7006–7410 | Store, UI |
| 8 | `FB.parseMermaid` / `FB.serialize` / `FB.reconcile` | Mermaid boundary | ~2134–2444 | GraphIR |
| 9 | `AI.run` / `showProposal` | Ask, Plan, Build | ~10210–10359 | Gemini, Store |
| 10 | `GeminiAdapter` | Standalone vs hosted transport | ~4888–5000 | Security, Bridge |
| 11 | `View3D.enter` + `FB.depth` | 3D | ~1809 and ~11463 | Canvas positions |
| 12 | `src/services/projectService.js` | Cloud save, conflict, offline | whole file | Firestore, cache |
| 13 | `src/services/projectState.js` | Counts and record shape | whole file | — |
| 14 | `firestore.rules` | What a client is actually allowed to do | whole file | plan field |
| 15 | `functions/ai.js` + `functions/metering.js` | Real AI and quotas | whole files | plans.js, secrets |
| 16 | `functions/billing.js` + `functions/webhooks.js` | Money and plan grants | whole files | Razorpay |
| 17 | `src/features/entitlements.js` + `functions/plans.js` | The two plan tables | both | must match rules numbers |
| 18 | `src/features/auth/AuthContext.jsx` + `workspaceService.js` | Sign-in side effects | both | Firestore |
| 19 | `src/pages/EditorPage.jsx` + `DashboardPage.jsx` | Hosted project UX and the cap hole | both | projectService |
| 20 | `src/pages/BillingPage.jsx` + `PaymentProcessingPage.jsx` | What “paid” means in the UI | both | subscriptions listener |

Then, only if you touch them: `IO` (exports), `Memory` (local RAG), `functions/admin.js`, `tests/firestore.rules.test.mjs`.

Ignore as current architecture: `MIGRATION.md` (says Firebase is future), `AGENTS.md` (describes only the single file).

---

# PART 27 — FOUNDER SUMMARY

## What I actually built

A visual systems editor that stores a real graph, speaks Mermaid, and can show that graph in 3D. Around it, a signed-in web app with a project dashboard, cloud save, three plans, a Gemini proxy that counts requests, and a Razorpay subscription flow whose authority is a webhook, not the browser.

The editor is still the original single HTML file. React hosts it. The cloud stores the editor’s save file as one JSON string per project.

## What is surprisingly advanced

- GraphIR with modules, groups, annotations, and a typed AI operation list that previews before apply.
- Mermaid parse, serialize, and reconcile, including a long shape list and honest “unsupported line” handling.
- Undo that stores deltas, with snapshot checkpoints when a change is huge.
- A layout engine with several algorithms and a web worker.
- A 3D view that does not invent a second model: height is computed, selection is shared, WebGL is optional.
- A hand-built GLB exporter.
- Local structural analysis (cycles, hubs, orphans).
- Rich local memory with chunking and in-browser embeddings.
- Firestore rules that refuse client-side plan upgrades, plus revision checks, plus an AI meter that reserves a slot before calling the model.
- Razorpay code that creates plans idempotently, reuses an in-flight subscription, verifies webhook signatures, and keeps an event ledger.

## What looks complete but isn't

- “3 projects on Free.” The New Project button checks. Duplicate and import do not. Rules do not.
- “100 blocks / 6,000 connections.” The real editor checks. Rules check integers the client is allowed to set to whatever it wants.
- “3D preview” on Free. The full view opens. Only idle orbit, the guided tour, PNG, and GLB are gated.
- Billing pages look finished. They are finished as UI. They are unproven until a webhook hits this project.
- Invoices and GST copy. The writer exists; the Razorpay field names are marked unverified in source.
- Admin “set plan” looks like billing. It only writes `users.plan`.
- Coupons. The function always says no.
- Landing “hand-off prompt.” It copies a built-in example diagram.
- `MIGRATION.md` and `AGENTS.md`. They describe a previous stage of the repo.

## What exists but isn't exposed

- Standalone offline IDE and its local project home.
- Gemini key vault (standalone).
- Slash-command memory.
- Eight layout algorithms and stress generators in the command palette.
- Module bundle import/export (export is plan-gated; easy to miss).
- `getUsage` and `serviceHealth`.
- Local rich-memory RAG (the Memory tab is easy to overlook; nothing in the React shell mentions it).
- 3D diff and impact modes (keys 3 and 4, palette).

## What is duplicated

The editor file and its `public/legacy` twin (currently identical). The landing file and its public twin (already not identical). Two project databases. Two AI transports. Two memory systems. Plan limits in the client, the functions, and the rules. Two “admin” ideas (key vault vs operator console).

## What should be protected from rewrites

`FB` graph core: parse, serialize, reconcile, `mut`, `applyOp`, layout, depth, diff, analyze. `Store.commit` and the undo model. The iframe message contract (`ready`, `load`, `snapshot`, `ai-request`, `config`). Firestore rules that lock `users.plan` and billing collections. `aiGateway` metering. Webhook signature checks.

Rewriting the canvas in React without a parity harness will drop modules, Mermaid reconcile, or undo.

## What should probably be consolidated

- Make `public/legacy/*` a build copy of the root HTML files so they cannot drift.
- One plan definition, with a test that rules, `plans.js`, and `entitlements.js` match.
- One explanation of memory: facts vs rich memory.
- Point `AGENTS.md` at this audit so the next coding agent does not “restore” the single-file-only architecture or re-add a client Gemini key to the hosted app.

## What I need to fix before users arrive

1. Server-side project cap, and the same cap on duplicate and import.
2. Stop trusting client-supplied graph counts.
3. A real conflict screen.
4. Live `users.plan` in the open editor.
5. Sidebar collapse on narrow screens.
6. Deploy and verify Gemini secret and Razorpay webhook before anyone is told AI or paid plans work.
7. Run the Firestore rules tests in CI.
8. Say, in the product, that chat and memory do not follow the account to another computer.

## What I should build next

Not a new product surface. Close the holes in the systems already advertised:

- Entitlements that match the rules and the buttons.
- Version storage that will not hit the Firestore document ceiling.
- A tested payment loop, including cancel and a failed renewal (`subscription.halted`).
- Then, if the editor is the thing people stay in, a short first-run that points at Mermaid paste, the inspector, and versions — the empty state already starts that, and it is the only onboarding the code has.

---

*End of audit. Runtime entry for the hosted product is `index.html` → `src/main.jsx` → `App.jsx` → `LegacyFrame` → `public/legacy/flowblocks.html?external=1`. The graph engine inside that file is the product.*

# Migration roadmap

Strangler migration of the FlowBlocks editor out of `LegacyFrame`'s iframe into native React,
without a big-bang rewrite. This is the working roadmap; the original brief (40 phases) is
preserved in full at the bottom of this file's git history / the session that authored it — this
version is the same intent, reordered around what actually exists in this repo today and updated
as phases complete.

## Non-negotiable rule

Legacy and new editor must be able to consume the same GraphIR test fixtures at every stage
(`tests/fixtures/graphir/`, proven by `tests/core/parity.test.mjs`). The legacy editor is not
retired until the Phase 36 checklist below passes. See `LEGACY-BEHAVIOR.md`.

## Current architecture (unchanged by this phase)

```
React + Vite shell → routing → auth → dashboard → billing → Firebase
  → EditorPage → LegacyFrame → iframe → public/legacy/flowblocks.html (the real editor)
```

Target:

```
React Application
├ App Shell / Dashboard (already React)
├ Editor (migrating out of the iframe, piece by piece)
│  ├ Graph Store          ✅ src/features/editor/state/createEditorStore.js
│  ├ Canvas               ⬜ not started
│  ├ Mermaid               ⬜ not started (engine ✅, panel ⬜)
│  ├ Inspector             ⬜ not started
│  ├ Modules               ✅ store-side (create/enter/exit/lock/dissolve) — ⬜ breadcrumbs UI
│  ├ AI Workspace          ✅ store-side (preview/apply/reject) — ⬜ Ask/Plan/Build UI
│  ├ Versions              ✅ store-side — ⬜ panel/compare UI
│  ├ Memory                ⬜ not started
│  ├ Command Palette       ⬜ not started
│  └ 3D View               ⬜ not started
├ Services (Project Persistence ✅ existing + migrate.js, AI Gateway ✅ existing, Billing ✅, GitHub ✅)
└ Firebase (✅ existing, unchanged by this phase)
```

No iframe, no duplicated editor HTML, no postMessage bridge, no hidden second app — that end state
is unchanged from the original brief. Getting there is staged; the iframe stays until parity is
proven per surface.

## File tree (`src/core/graph` — done; the rest is where it's headed)

```
src/
  core/
    graph/
      namespace.js index.js          ✅ registry + public API
      ids.js clone.js factories.js indexing.js delta.js stress.js   ✅
      geometry.js validation.js      ✅ (geometry: node sizing/first-placement; validation: GraphIR contract checks)
      mermaid/
        mermaidIds.js parser.js serializer.js reconcile.js   ✅
      modules.js mutations.js        ✅
      layout/
        algorithms.js index.js       ✅ (index.js: createLayoutJob, wraps the Vite worker)
      analysis/
        depth.js diff.js analyze.js  ✅
      operations.js search.js templates.js   ✅
    project/
      migrate.js                     ✅ migrateProjectRecord / deserializeLegacyProject / serializeProject
  workers/
    layout.worker.js                 ✅
  features/
    editor/
      state/
        createEditorStore.js         ✅ the one authoritative store
        graphActions.js              ✅ the only mutation entry point
        history.js versions.js       ✅
        modes.js                     ✅ unionOf / compareMode (legacy preview & compare views)
      canvas/          ✅ Stage.jsx (legacy #stage + every gesture), NodeBlock.jsx (.blk markup),
                          stageModel.js, edgeRouting.js (legacy router, verbatim), edges.js,
                          magnet.js (declutter + live repulsion), measure.js, viewport.js
      sidebar/         ✅ Sidebar.jsx (Structure/Mermaid/Modules/Versions/Memory/Chat), MermaidPane.jsx
      inspector/       ✅ Inspector.jsx (node/multi/edge/group/project/version/compare/proposal)
      ai/              ✅ AIDock.jsx (floating dock + sheets), stores.js (chat + fact memory)
      memory/          ✅ memory.js (Rich Memory on the legacy IndexedDB), MemoryUI.jsx, moduleBundle.js
      view3d/          ✅ index.js (lazy handle), engine.js + glb.js (own chunk), View3DLayer.jsx (host + HUD)
      EditorShell.jsx  ✅ legacy toolbar + workspace, UI controller, legacy keyboard map
      dialogs.jsx Menu.jsx io.js settings.js EditorContext.js icons.js Icon.jsx   ✅
  pages/
    EditorPage.jsx      ✅ rewritten: owns the store directly, no iframe
    (/legacy/:projectId  → redirects to /app/:projectId; the classic editor page is retired)
  services/
    projectService.js billingService.js githubService.js   ✅ existing, unchanged
    aiService.js   ✅ new: direct aiGateway calls (Ask/Plan context + system prompts + memory augmentation), no iframe relay
tests/
  core/            ✅ parity.test.mjs, geometry.parity.test.mjs, migrate.test.mjs, editorStore.test.mjs, legacyCore.mjs
  fixtures/        ✅ build-fixtures.mjs + graphir/*.json
  e2e/             ✅ cdp.mjs (zero-dependency Chrome driver), harness.html/.jsx (editor without auth), editor.e2e.test.mjs
docs/
  react-rebuild/   ✅ this folder
scripts/
  build-editor-css.mjs  ✅ regenerates src/styles/fb-editor.css from the legacy stylesheet
src/styles/
  fb-editor.css         ✅ generated: legacy CSS scoped with :where(.fb-editor, .fb-ui)
  fb-editor-host.css    ✅ placement + resets for global class-name collisions (loads before fb-editor.css)
```

Not mandatory as an exact tree — maintain the boundaries (pure core has zero React/DOM imports;
editor state has zero DOM imports; UI components are the only layer allowed to touch the DOM),
not the exact file names.

## State store: a plain store, not Zustand

The brief suggested Zustand "or a carefully designed reducer/store architecture."
`createEditorStore.js` is the latter: a plain closure-based store (`getState`/`subscribe`/actions)
with no dependency, because the store's job here — one GraphIR, one undo/redo stack, one
transaction slot, proposal/compare modes — is a direct port of `Store`'s existing, already-correct
semantics (`Store.commit`, `Store.begin`/`end`, `Store.doUndo`/`doRedo`), not something that
benefits from a general-purpose state library. `useEditorStore.js` (a thin `useSyncExternalStore`
hook with a selector + shallow-equal check, so a component only re-renders when the slice it reads
actually changes) is the only React-specific file this needed — every panel and the canvas use it.
Revisit the "no dependency" choice only if a real ergonomic pain shows up; none has yet.

## State domains (persisted vs. ephemeral, as implemented)

**Persisted** (`store.record()`): `graph`, `versions`, `headVersionId`, `viewports`,
`memoryVersions`, plus any unrecognized top-level record fields (`passthrough`, so a GitHub
integration field the store doesn't know about round-trips untouched).

**Ephemeral** (session only, reset on `store.load`): `selection` (nodes/edges/group),
`context.activeModuleId`, `viewport`, `editorMode` (`live|preview|compare|proposal`), `proposal`,
`preview`, `compare`, the transaction slot, and session
undo/redo history (`history.js` — explicitly never persisted, matching legacy `Store.undo`/`redo`
being in-memory only).

## Status: native editor at full legacy parity; the classic iframe editor is retired

`/app/:projectId` (`EditorPage.jsx`) renders the **native** editor directly, with no iframe,
`LegacyFrame` or `postMessage` bridge. It is a legacy-parity rebuild:

- The same DOM ids and classes.
- The legacy stylesheet, verbatim (`fb-editor.css`).
- The same toolbar, segmented sidebar, stage chrome, floating AI dock, grouped inspector, palette,
  sheets and menus.
- The legacy gesture and keyboard code, ported onto the editor store's commit and transaction API.

Side-by-side headless Chrome comparisons against the legacy iframe show identical geometry for
every major element at 1440, 1024 and 390px, in light and dark (see `INTERACTION-CONTRACT.md` →
"Verified").

Ported in this pass, previously classic-only:

- Minimap.
- Magnetic declutter and live repulsion.
- Edit/resize mode and 8-point resize.
- Reconnect by dragging an edge knob.
- The legacy edge router.
- Mermaid module scope.
- Version preview and A/B compare on the canvas.
- Chat history and fact memory per project, plus slash commands.
- **Rich Memory**: same IndexedDB, inspector section, sidebar tab, semantic search.
- Portable module bundles.
- Complete backup export and restore.
- Canvas typography.
- The Admin & Security sheet (hosted form).

Ported in the final pass:

- **The 3D view.** The legacy engine was ported verbatim onto an adapter (`view3d/engine.js`,
  `glb.js`) behind a small lazy handle (`view3d/index.js`). The engine is its own chunk, so the 2D
  path pays 0 KB. It includes depth modes, atmosphere, lighting, orbit, the guided tour, PNG/GLB
  export with plan gating, persisted mode/camera, and full GPU disposal.
- **Rich Memory in AI prompts.** CAG scope summaries (refreshed in the background, AI-written with a
  heuristic fallback) and RAG hits with `[[id]]` citation chips that reveal their source. RAG
  skips the embedding model when nothing in scope is indexed.
- **A committed browser E2E suite** (`tests/e2e/`, `npm run test:e2e`): a zero-dependency CDP driver
  sending trusted input to headless Chrome.

**Retirement done:**

- `/legacy/:projectId` now redirects to `/app/:projectId`.
- `LegacyEditorPage` is deleted.
- `LegacyFrame` no longer carries the editor or the postMessage bridge; it only hosts the static
  landing page.

**Deliberately kept:** `public/legacy/flowblocks.html` stays in the repo, unmodified. It is:

- the parity oracle for `tests/core`;
- the source `scripts/build-editor-css.mjs` generates the editor stylesheet from;
- still a standalone offline app when opened directly.

## Implementation order (adjusted from the brief to reflect what's actually next)

1. ~~Extract GraphIR + pure graph engine~~ ✅
2. ~~Build parity tests~~ ✅
3. ~~React graph store~~ ✅ (`createEditorStore` + `graphActions` + `history` + `versions`)
4. ~~React canvas~~ ✅ the legacy DOM (`.blk` blocks, SVG edges, frames, labels, bulk LOD canvas) in `Stage.jsx`/`NodeBlock.jsx`
5. ~~selection / drag / pan / zoom~~ ✅ legacy gestures ported (marquee, block/frame drag with magnetic repulsion, 8-point resize, space-pan, wheel batching, cursor-anchored zoom)
6. ~~node create/delete/duplicate/rename~~ ✅ (N, Tab quick-add, double-click, Enter, ghost input, palette)
7. ~~edges / reconnect~~ ✅ "+" handle connect, knob-drag reconnect, legacy edge router
8. ~~inspector~~ ✅ legacy grouped inspector for every selection and mode
9. ~~modules~~ ✅ crumbs, enter/exit, collapse, expand-in-place, lock, dissolve, bundles
10. ~~Mermaid~~ ✅ legacy MM port including module scope
11. ~~undo/redo~~ ✅ transaction grouping, ⌘Z/⇧⌘Z/⌘Y
12. ~~auto layout~~ ✅ animated, all 8 algorithms, worker for large graphs
13. ~~groups~~ ✅ create, rename, style, convert (single and all), declutter
14. ~~notes~~ ✅ all 4 kinds
15. ~~versions~~ ✅ save, preview, compare A/B, restore
16. ~~persistence~~ ✅ same debounce/conflict/offline machine, gated on `rev`
17. ~~command palette/search~~ ✅ the full legacy command list
18. ~~AI~~ ✅ floating dock, Ask/Plan/Build, proposal sheet, chat + fact memory, slash commands
19. ~~3D~~ ✅ legacy engine ported verbatim, lazy chunk, pixel-identical to legacy in Layers mode
20. ~~memory~~ ✅ Rich Memory on the legacy IndexedDB, including CAG/RAG prompt augmentation and citations
21. ~~responsive~~ ✅ legacy breakpoints verbatim; checked against legacy at 1440/1024/390px in headless Chrome
22. ~~parity audit~~ ✅ engine: `tests/core` (byte-for-byte vs legacy); UI: `tests/e2e` (15 browser tests)
23. ~~cutover~~ ✅ `/app/:projectId`
24. ~~remove iframe~~ ✅ legacy editor route redirects to the native editor; the bridge is gone

Do not skip ahead on a foundational parity regression. Run `npm run test:core` after every change
to `src/core/graph` or `src/features/editor/state`.

## Deferred phases

- **24 (entitlements)** ✅ done for the native editor: `EditorPage.jsx` passes `entitlements` into
  `store.setLimits` (node/edge/version caps → the same "blocked, with an upgrade prompt" UX as
  legacy's `Store.commit` gate) and into the AI dock (AI lock screen); portable module export is
  gated on `moduleExport`. `canUseFeature`-style
  hooks for 3D/GLB/etc. have no native surface to gate yet since those features aren't ported.
- **25–26 (responsive editor)** ✅ the legacy breakpoints come with the verbatim stylesheet;
  compared against the legacy iframe at 1440, 1024 and 390px in headless Chrome.
- **27 (accessibility)** partial: labelled controls, `aria-pressed`/`aria-selected`/`aria-live`
  where it mattered most (toolbar toggles, tabs, palette, save status), `:focus-visible` inherited
  from `tokens.css`. Not audited with a screen reader or a full keyboard-only pass.
- **28 (error boundaries)** not added around the new editor subtree yet — `ErrorBoundary` in
  `App.jsx` still catches a crash, just at the whole-app granularity rather than per-feature.
- **29 (UI design pass)** superseded: the editor now reuses the legacy design system verbatim
  (exact visual parity was the requirement), so any future design pass applies to the shared
  stylesheet source.
- **31–32 (test layers)** `tests/core` covers the engine with legacy-comparison parity;
  `tests/core/editorStore.test.mjs` covers the store+actions layer with real scenarios. There is
  **no component-level test coverage** for the new `.jsx` files — this repo has no component test
  runner configured (no `@testing-library/react`, no `jsdom`/`happy-dom`, no vitest). What stands
  in for it this session: every new component was rendered once via `react-dom/server` inside a
  real `createEditorStore`+`createGraphActions` pair (`vite.ssrLoadModule`, no mocks) as a smoke
  check, and `npm run build` was used repeatedly as a whole-app compile/resolve check. The browser
  layer is now covered by `tests/e2e` (`npm run test:e2e`): 15 end-to-end tests in headless Chrome
  with trusted mouse/keyboard input through the DevTools Protocol, on the real `EditorShell`, with
  no new dependencies (Node's built-in WebSocket; Chrome/Edge found locally or via `CHROME_PATH`).
- **33 (feature flags / fallback route)** ✅ done, but simpler than proposed: no `VITE_REACT_EDITOR`
  flag — `/app/:id` is unconditionally native. The `/legacy/:id` fallback served its purpose during
  the migration and now redirects to the native editor.
- **34 (data migration)** ✅ `migrateProjectRecord` exists and is what `EditorPage.jsx` now calls
  via `store.load()` for every project open — this is the "remaining step" the previous draft of
  this doc flagged as outstanding; it's wired in now, not just available.
- **37 (GitHub-ready architecture)** unchanged from before: `repoSources` stays on nodes,
  additive, separate from the graph engine, as `GRAPHIR-CONTRACT.md` describes.
- **38–39 (analytics / perf observability)** a `track(event)` hook exists in `graphActions`'
  wiring (`EditorPage.jsx` calls `window.gtag?.(...)` if present) for the short list of events the
  brief names (`node_created`, `edge_created`, `module_created`, `mermaid_imported`, `ai_apply`);
  most of the brief's event list and all perf-observability metrics are not instrumented.

## Phase 36 — legacy retirement checklist

Reproduced from the brief. Every box is now checked, and the runtime retirement it gated has been
carried out (see "Status").

- [x] existing projects load — `migrateProjectRecord`, wired into the real load path
- [x] Firebase save/load works — same `saveProjectRecord`/conflict state machine as before
- [x] AI works — Ask/Plan/Build, direct `aiGateway` calls, with facts + CAG + RAG context
- [x] Mermaid works — bidirectional, with module scope
- [x] versions work — save/preview/compare/restore
- [x] 3D works — native, verified with WebGL in the E2E suite and pixel-compared against legacy
- [x] memory works — Rich Memory native on the shared IndexedDB, including AI retrieval
- [x] billing entitlements work — plan limits, AI gate, 3D snapshot/GLB/tour/orbit and module export gating
- [x] regression tests pass — `test:core` (30), `test:client` (2), `test:functions` (18), `test:e2e` (15)

What is *not* deleted, on purpose: `public/legacy/flowblocks.html` (test oracle + CSS source,
never modified) and the landing page's static iframe.

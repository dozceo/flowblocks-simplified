# GraphIR contract

GraphIR is the product, not an implementation detail. This document is the contract the React
rebuild must not silently change. It supersedes nothing in `UI-AUDIT.md` /
`FLOWBLOCKS-REPO-MASTER-AUDIT.md` — it exists so `src/core/graph` has a written spec to be
checked against, alongside the parity harness (`tests/core/parity.test.mjs`).

## Source of truth

The legacy pure core lives at `public/legacy/flowblocks.html` (this is the file the app actually
serves — see `docs/react-rebuild/LEGACY-BEHAVIOR.md` for why the root `flowblocks.html` is not
it), lines 1302–3852, marked `FlowBlocks Core — pure, DOM-free logic`. Every function in
`src/core/graph/**` is a verbatim line-range extraction from there (see the header comment each
file carries, and `docs/react-rebuild/MIGRATION-ROADMAP.md` Phase 1 for the extraction method).
Where the legacy body was not DOM-free (`FB.LayoutJob`'s Blob worker; `FB.index`'s `Store` peek;
Mermaid parsing's `Settings.get('arrowStyle')` read), the substitution is called out in the file
and is covered by a parity test — see "Intentional differences" below.

## Shape

```
GraphIR = {
  project: { id, name, createdAt, updatedAt },
  board:   { direction: 'LR'|'RL'|'TB'|'BT', arrowStyle?: 'curved'|'straight' },
  nodes:   FBNode[],
  edges:   FBEdge[],
  groups:  FBGroup[],
  modules: FBModule[],
  notes:   FBNote[],
  metadata:{ classDefs: Record<string,string>, unsupported: string[], schema: number, layerColors?, view3dPrefs?, tourOrder? }
}
```

### Node (`FBNode`)
`id, mermaidId, label, shape, type, status, description, tags[], owner, x, y, scale?, parent,
classes[], style, w?, h?, align?, valign?, fillColor?, moduleRef?, statusChangedAt?`

- **`node.parent` is a MODULE id, or `null`. It is never a node id and never a group id.**
  Validated by `src/core/graph/validation.js`; a fixture regression test asserts this
  (`tests/core/migrate.test.mjs`). This is the single most consequential invariant in the whole
  data model — an editor feature that resolves "what contains this node" must look it up through
  `FB.index(g).moduleByNode` / `node.parent → modules.find(m => m.id === parent)`, never by
  treating `parent` as another node's id.
- `x`/`y` are 2D view-state (module-local when `parent` is set — see "Coordinate spaces" below),
  not semantic data. `scale` (0.4–3.0) and `w`/`h` (explicit size override) are also view-state.
- Rich fields (`type`, `status`, `description`, `tags`, `owner`) are semantic data and must survive
  every Mermaid round-trip via `FB.reconcile` (see MERMAID-CONTRACT section below).
- `repoSources` (added by the GitHub import feature) and any other field not listed above are
  **unknown-but-preserved**: nothing in `src/core/graph` or `src/core/project/migrate.js` may drop
  a field it doesn't recognize.

### Edge (`FBEdge`)
`id, source, target, label, relationshipType, description, stroke: 'solid'|'dotted'|'thick'|
'invisible', head: 'arrow'|'none'|'circle'|'cross', bidir, arrowStyle?: 'auto'|'curved'|'straight',
colorOverride?`. `source`/`target` are node ids. An edge whose endpoint no longer exists is a
"dangling" edge — kept in the array (never silently dropped) but skipped by `FB.serialize`;
`validateGraph` reports it as a warning, not an error.

### Group (`FBGroup`)
`id, name, mermaidId, nodeIds[], parentGroupId, parent, color?, shadow?`. `parent` here is also a
module id (or null) — the context the group lives in — exactly like a node's `parent`.
**Group ≠ module.** A group is membership + display; a module is a real nested graph context that
changes what's visible, what Mermaid emits, and what AI sees. `FB.mut.convertGroupToModule` is the
only sanctioned group→module promotion path.

### Module (`FBModule`)
`id, nodeId, name, collapsed, masterModuleId, linked, moduleVersion, sourceModuleId, locked?`.
`nodeId` points at the node that *represents* the module on the canvas (that node's own `parent`
is the *module's own container*, i.e. one level up — modules nest by nesting their representative
nodes). `masterModuleId`/`linked` are schema-only placeholders (see LEGACY-BEHAVIOR.md's "hidden
features" table) — do not build a linked-module feature on them without a fresh design.

### Note (`FBNote`)
`id, kind: 'note'|'decision'|'assumption'|'risk', title, body, targetType: 'node'|'edge'|'module'|
'version'|'project'|'group', targetId, createdVersion, createdAt`. These are graph annotations,
part of GraphIR — **not** the same system as Rich Memory (`src/features/editor/memory/`, stored in the separate `flowblocks-memory` IndexedDB; see
MIGRATION-ROADMAP Phase 12). Do not merge the two.

## Coordinate spaces

A node's `x, y` are relative to its own module context: root-level nodes are in world space;
a node with `parent = M` is positioned relative to module `M`'s own origin (see
`FB.mut.createModule`, which re-centers children around 0,0 on module creation). `FB.visibleModel`
is what resolves a context into the flat set of visible nodes/edges/frames for a given module —
this is the canonical "what do I draw" function, and it is the only correct way to compute
canvas-space content; do not walk `nodes`/`edges` directly for rendering.

## Mermaid is interchange, not truth

`FB.serialize(GraphIR) → { text, lineMap }` and `FB.parseMermaid(text) → { graph, errors, partial,
lineMap }` are pure conversions. **`FB.reconcile(current, parsed)` is what makes a Mermaid edit
safe**: it re-matches nodes by `mermaidId`, restores internal `id`s, positions, and rich fields
(`description, type, status, owner, tags`), re-matches edges by `(source, target)` occurrence, and
re-promotes subgraphs that used to be modules back into modules. **Never replace a live graph with
a freshly-parsed one on a Mermaid edit — always reconcile.** `FB.placeNewNodes` grids nodes that
reconcile left at `NaN, NaN` (brand-new from the edit) into free space instead of leaving them
stacked at the origin.

Unsupported Mermaid (non-flowchart diagram types, `click`/`linkStyle`/`accTitle`/`@{`/directives)
is rejected up front (non-flowchart) or preserved verbatim in `metadata.unsupported` and re-emitted
as trailing comments by the serializer (flowchart-only unsupported lines) — never silently dropped.

## Typed operations (AI + editor)

`FB.OP_TYPES` = `createNode, updateNode, renameNode, deleteNode, createEdge, updateEdge,
deleteEdge, createGroup, createModule, moveNodeToModule, addNote, addDecision, addAssumption,
addRisk, changeLayout`. `FB.validateProposal` shape-checks a response before anything touches
GraphIR; `FB.applyOps` applies a list to a **clone**, rolling back any single failed op without
aborting the rest, and returns `{ graph, results[] }` — the input graph is never mutated. This is
the only channel through which AI (or any future automation) may change the graph; UI actions use
the same `FB.mut.*` / `FB.applyOp` primitives underneath (see `src/features/editor/state/
graphActions.js`), so undo, plan-limit gating, and versioning apply uniformly.

## Intentional differences from the legacy body

Documented here because the parity harness enforces everything *not* listed:

1. **`FB.index`'s global peek.** Legacy: `if (typeof Store !== 'undefined' && Store.graph === g &&
   Store.idx) return Store.idx;`. New: `FB.indexResolver(g)`, set once by the editor store
   (`setIndexResolver` in `src/core/graph/index.js`). Same effect (serve a live index for the live
   graph), no global.
2. **Mermaid parser's arrow-style default.** Legacy read `Settings.get('arrowStyle')`
   (`localStorage`) directly inside `FB.parsers.flowchart`. New: `parseMermaid(text, { defaultArrowStyle })`
   — the caller (editor store / import action) passes the user's setting in. Behavior is identical
   when the caller passes the same value Settings would have held.
3. **Layout worker transport.** Legacy built a Worker from a `Blob` of `fn.toString()`. New:
   `src/workers/layout.worker.js`, a real Vite module worker importing `runLayout` from the same
   `src/core/graph` the main thread uses. The algorithms themselves are byte-identical (parity
   tests cover every `FB.runLayout` algorithm × direction combination).
4. **Text measurement in `nodeSize`/`ensurePositions`.** Legacy used a live `<canvas>` 2D context
   plus `Settings.get(...)` reads (`src/core/graph/geometry.js`'s header comment). New: measurement
   arrives as `opts.measure` (any function matching `(text, font) => width`) and typography as
   `opts.{fontSize,align,boxFit,fontFamily}`, so the module stays DOM-free; the editor's canvas
   layer supplies a real `CanvasRenderingContext2D`-backed measurer, tests use
   `approxMeasure` (parity is checked against the *algorithm*, not the exact font metrics — see
   `tests/core/geometry.parity.test.mjs`, which stubs the same deterministic measurer on both
   sides so the comparison is exact regardless).

5. **Nested modules keep their parent through a Mermaid round-trip (behavior fix).**
   - The legacy bug: legacy `reconcile` converted the outer module first, and that step cleared
     the `parentGroupId` of the subgraphs nested inside it before the inner subgraph was
     converted. So on every Mermaid edit at root scope, a nested module's node lost its
     `parent` and escaped to the root.
   - The fix: the new engine records each subgraph's parent before converting, and converts
     outermost-first by depth.
   - How parity still holds: `tests/core/parity.test.mjs` (`applyIntentionalDifferences`)
     re-runs the legacy scenario with only that parent restored, so placement, diff and summary
     are still compared byte for byte.
   - The invariant itself is tested for every fixture in `tests/core/mermaidInvariants.test.mjs`.
   - This is the first difference that changes observable behavior.

6. **Undo of deleted nodes/edges restores original array order (behavior fix).**
   - The legacy bug: `ndel` / `edel` invert paths did `array.push`, so Ctrl+Z after deleting the
     first connection left that connection at the *end* of `graph.edges` (same for nodes). Mermaid
     serialization and "same graph" comparisons then disagreed with the pre-delete state.
   - The fix: `changeRecord` stores the pre-delete index on each `ndel`/`edel`, and
     `applyDeltaOps` splices back at that index (low→high when restoring several).
   - How parity still holds: `tests/core/parity.test.mjs` strips `i` when comparing ops to legacy,
     then accepts the new engine's `undoRestores` / `redone` for those mutations.
   - Regression: `tests/core/undoOrder.test.mjs`.

Any further intentional difference must be added to this list *and* to the excluded-key handling
in `tests/core/parity.test.mjs`/`geometry.parity.test.mjs` in the same change.

## Where the schema-level (not GraphIR-level) contract lives

Project-record migration (`schemaVersion`, `versions[]`, `viewports`, Firestore's
`serializedState` wrapper) is a separate, larger contract — see `src/core/project/migrate.js` and
`tests/core/migrate.test.mjs`. GraphIR is what's *inside* `record.graph` and inside every
`version.snapshot`.

### Cloud storage of version snapshots

In Firestore, the project document's `serializedState` keeps **version metadata only**. Each such
version carries `snapshotStored: true`, and its `snapshot` lives at
`projects/{projectId}/versions/{versionId}` as `{ ownerUid, snapshot: <GraphIR JSON>, createdAt }`.

- The snapshot documents are written and deleted in the same transaction as the project document
  (`src/services/projectService.js` + `src/services/versionStorage.js`).
- `getProject` and `getCloudProject` put the snapshots back inline, so the editor store, the local
  IndexedDB cache and exports always see complete records.
- Records that still have inline snapshots load unchanged. Their next save moves the snapshots out.
- A version marked `snapshotStored` without an inline snapshot (for example, a rename from the
  dashboard list) keeps its stored document. Only versions that have been removed from `versions[]`
  get their document deleted.

### Cloud encoding of `serializedState`

- States over 256 KB are stored gzip-compressed as `gz1:<base64>`. Smaller ones stay plain JSON.
  The code is `src/services/stateCodec.js`, mirrored for Cloud Functions in
  `functions/stateCodec.js`.
- Without compression, Pro's advertised 6,000 blocks and connections (about 1.25 MB of JSON) could
  not fit the 1 MiB document. Compression makes it about 10× smaller.
- Every reader decodes: `projectService`'s `fromCloud`, and `functions/projectAudit.js`. The local
  cache, the editor store and exports always hold plain JSON.
- Clients from before this change can't read a `gz1:` state. Only projects over 256 KB are
  affected, and old tabs pick up the new bundle on reload.

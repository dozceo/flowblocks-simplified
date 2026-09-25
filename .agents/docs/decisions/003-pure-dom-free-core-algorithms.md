# ADR-003: Separation of Pure DOM-Free Core Logic

## Context
In client-side graphical applications, core graph operations (parsing, layout calculation, diffing, linting, AI transformations) frequently become tightly coupled with DOM elements, SVG structures, and event listeners. This coupling prevents unit testing in headless environments, blocks porting algorithms to Web Workers, and causes fragile rendering cascades.

## Decision
Enforce a strict architectural boundary: all core computational logic is scoped under the `FB` namespace ([lines 1115–2635](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1115-L2635)) and must remain completely pure and free of DOM, `window`, or `document` dependencies:
- **Depth Calculation**: [`FB.depth.compute()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1271)
- **Mermaid Parsing**: [`FB.parseMermaid()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1603)
- **Serialization**: [`FB.serialize()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1639)
- **Reconciliation**: [`FB.reconcile()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1727)
- **Sugiyama Layout**: [`FB.layout()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1990)
- **Semantic Diff**: [`FB.diff()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2300)
- **AI Operations**: [`FB.applyOp()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2379)
- **Analysis Linter**: [`FB.analyze()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2523)

DOM manipulation and WebGL rendering are strictly isolated in downstream consumers: `Canvas`, `View3D`, `MM`, and `Inspector`.

## Consequences

### Positive
- **High Testability & Verification**: Core logic can be evaluated directly in Node.js or Web Workers with zero mocking of the DOM.
- **Deterministic AI Transactions**: Invalid operations proposed by Gemini are rejected by `FB.applyOp` before any UI state or DOM elements are touched.
- **Worker Ready**: Heavy algorithms (layout and analysis) can be offloaded to Web Workers without code rewrites.

### Negative / Trade-offs
- Coordinate conversions and measurements (e.g. text width bounding boxes) must be passed explicitly into algorithms rather than queried directly via `getBoundingClientRect()`.

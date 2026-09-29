# Performance baseline

`npm run bench:core` measures the pure graph engine and the editor store in Node. It does not
measure browser rendering. Run it before and after any change to `src/core/graph` or
`src/features/editor/state`, and update this table when the numbers move.

`tests/core/perf.guard.test.mjs` (part of `npm run test:core`) is the regression guard. Its
budgets are loose, about 50× the times below. They are there to catch complexity blow-ups, not
small slowdowns.

## Baseline

Measured 2026-09-29, Node 24.14, on the development Windows laptop. Each value is the median of 5
runs after one warm-up. The graph is the stress kind `modules` with varied shapes, so it includes
nested modules.

| Blocks | Connections | Serialize → Mermaid | Parse Mermaid | Reconcile 1-label edit | Layout (smart) | Layout (layered) | Analyze | Depth (layers) | Save `JSON.stringify` | Store commit (add block) | Store undo |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 104 | 96 | 0.55 ms | 1.11 ms | 1.78 ms | 0.60 ms | 0.79 ms | 0.24 ms | 0.13 ms | 0.08 ms | 0.74 ms | 0.40 ms |
| 520 | 480 | 2.98 ms | 3.56 ms | 8.35 ms | 2.94 ms | 2.73 ms | 1.59 ms | 0.42 ms | 0.42 ms | 3.01 ms | 1.91 ms |
| 1,040 | 960 | 5.31 ms | 7.53 ms | 19.4 ms | 3.14 ms | 4.03 ms | 4.05 ms | 0.75 ms | 0.90 ms | 6.92 ms | 3.85 ms |
| 2,080 | 1,920 | 11.3 ms | 11.7 ms | 40.4 ms | 6.12 ms | 9.56 ms | 13.0 ms | 1.57 ms | 1.86 ms | 10.4 ms | 6.67 ms |

Everything scales about linearly up to 2,000 blocks. The slowest step is reconcile after a Mermaid
edit, at about 40 ms for 2,000 blocks. It runs debounced, so this stays well inside an
interactive budget.

## Fixed: structural analysis was O(modules × edges × nodes)

Before commit `perf(core)`, `FB.moduleIO` called `FB.isDescendantOf` for both ends of every edge.
Each call rebuilt the whole graph index whenever the graph had no cached index.

| Blocks | Analyze before | Analyze after |
|---|---|---|
| 500 (20 modules) | 1.9 s | 1.6 ms |
| 1,000 (40 modules) | 16.6 s | 4.0 ms |

The live inspector usually got a warm index from the editor store, so the slowdown showed up
elsewhere:
- AI context building, and memory scoping to a module
- module bundle export
- any analysis of a graph copy: previews, proposals and tests

Now:
- `isDescendantOf(g, nodeId, moduleId, idx)` and `moduleIO(g, moduleId, idx)` accept a prebuilt
  index.
- Every whole-graph caller builds the index once.
- Outputs are unchanged. The legacy parity tests still pass byte for byte.

## Browser baseline

`npm run bench:editor -- --prod` builds the E2E harness for production and drives it in headless
Chrome through the CDP driver. The graph is the stress kind `branch` laid out with the smart
layout, at a 1440×900 viewport. Measured 2026-09-29.

| Graph blocks | DOM blocks at fit zoom | Ready | Pan frame (median / p95) | Drag frame (median / p95) |
|---|---|---|---|---|
| 100 | 100 | 1,758 ms (cold start) | 7.0 / 14.0 ms | – |
| 500 | 356 | 790 ms | 7.0 / 27.8 ms | 27.8 / 55.6 ms |
| 1,000 | 0 (bulk LOD canvas) | 496 ms | 7.0 / 48.7 ms | – |
| 2,000 | 0 (bulk LOD canvas) | 705 ms | 7.0 / 76.5 ms | – |

How to read this table:
- **Headless Chrome rasterizes in software.** The largest profile bucket during a drag at 500
  blocks is `(program)`, which is native style, layout and paint, not our JavaScript. Blocks are
  already memoized on primitive props, and moves mutate positions in place.
- **Real-GPU numbers will be lower.** Treat this table as a way to compare runs on the same
  machine, not as user-facing frame times.
- **"–" means no drag was measured.** At 1,000+ blocks at fit zoom, the stage draws on the bulk
  LOD canvas, so there is no DOM block to drag until you zoom in. At 100 blocks the probe found no
  block with room to move inside the viewport.

## Not measured yet

- Drag and pan on real GPU hardware (see the caveat above).
- 3D initialization.

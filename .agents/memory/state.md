# FlowBlocks — Repository State & Current Status

## Current Status: DONE
- **Core Architecture & Single-File IDE**: Self-contained single-file delivery (`flowblocks.html`) with zero build step, Apple HIG token system, and offline IndexedDB persistence.
- **GraphIR & Bidirectional Sync**: Authoritative GraphIR model, 14 node shapes, Mermaid flowchart parser, serializer, and reconciliation preserving IDs, coordinates, and metadata.
- **2D Canvas**: 60fps pan/zoom, isolated node drag, port routing, auto-layout (LR/TB/RL/BT), declutter/magnetic repulsion, module drill-in with breadcrumbs, and command palette (`Cmd/Ctrl+K`).
- **WebGL 3D Depth Engine**: Lazy-loaded Three.js r149 / Anime.js (0 KB cost to 2D), 4 depth modes (`flat`, `layers`, `impact`, `diff`), orbital camera, 2D↔3D morphing, edge particle flows, status glow, and zero-dependency binary GLB export.
- **AI Integration**: Gemini REST adapter with multi-turn chat history, SSE streaming, and 3 modes: Ask (read-only QA), Plan (semantic diff preview before commit), and Build (direct application).
- **Static Analysis**: Pure linter checking for cycles (Tarjan SCC), SPOF hubs, orphans, sinks, and unlabeled edges.

## In Progress / Next Scope
- **AI Plan Ghosting with Per-Block Accept/Reject**: Moving from all-or-nothing diff acceptance to granular per-block and per-edge review.
- **Presentation Tour Mode**: Guided camera animation path stepping through annotated nodes and modules.
- **Version Time Tunnel**: Scrubbing historical version snapshots as stacked 3D spatial Z-slices.

## Known Issues & Constraints
- **Cold-Start 3D Offline Limitation**: 3D view requires network connectivity on first launch to fetch Three.js and Anime.js from jsDelivr CDN; displays graceful fallback toast if offline.
- **IndexedDB Quotas in Private Browsing**: Private/incognito browsing windows may restrict IndexedDB; fallback to in-memory `Map` is automatic, but persistent saving requires manual JSON export.
- **High-Density Cross-Module Edges**: Deeply nested cross-module edges can occasionally cross block boundaries before auto-layout or magnetic repulsion (`Shift+M`) is invoked.

## Open Architectural Questions
1. **Desktop App Packaging**: Will FlowBlocks retain single-file HTML as its primary target, or package with Tauri/Vite for local filesystem `.mmd` watcher integration?
2. **Real-Time Collaboration**: When multiplayer editing is introduced, should GraphIR adopt CRDTs (e.g., Yjs) or an operation-based locking approach over the Store?
3. **External Status Ingestion**: What schema should be adopted for streaming live health/alert states from CI/CD, Prometheus, or Linear directly into `FBNode.status`?

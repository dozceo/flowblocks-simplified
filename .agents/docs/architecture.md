# FlowBlocks — Architecture & Module Map

## System Topology & Data Flow

FlowBlocks follows a strict unidirectional data flow centered around an authoritative, memory-resident system model ([`GraphIR`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1128)). Neither the 2D canvas, the 3D WebGL scene, nor the Mermaid code panel is authoritative; all are reactive projections of [`Store.graph`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3087).

```
   [Mermaid Text Editor]            [2D DOM/SVG Canvas]           [3D WebGL Depth View]
       (MM Panel)                    (Direct Drag/Drop)                (View3D)
           │                                 │                             │
    FB.parseMermaid()                  Canvas.onPointer()            Camera orbit / Z
    FB.reconcile()                     Store.commit()                (View-only)
           │                                 │                             │
           ▼                                 ▼                             ▲
   ┌───────────────────────────────────────────────────────────────────────┴──┐
   │                       STORE (Single Source of Truth)                     │
   │  • Current GraphIR (nodes, edges, groups, modules, notes, metadata)      │
   │  • Snapshot Undo/Redo Stacks (150 entries)                               │
   │  • Named Version Lineage & Autosaves                                     │
   └───────────────────────────────────┬──────────────────────────────────────┘
                                       │ Debounced persistence (400ms)
                                       ▼
                       IndexedDB (`flowblocks` / `projects`)
```

---

## Authoritative Core Data Model: GraphIR

Defined in [lines 1122–1128](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1122-L1128):
```typescript
interface GraphIR {
  project:  { id: string, name: string, createdAt: number, updatedAt: number };
  board:    { direction: 'LR' | 'RL' | 'TB' | 'BT', arrowStyle?: 'curved' | 'straight' };
  nodes:    FBNode[];     // id, mermaidId, label, shape (14 types), type, status, description, tags, owner, x, y, scale, parent
  edges:    FBEdge[];     // id, source, target, label, relationshipType, stroke, head, bidir, arrowStyle
  groups:   FBGroup[];    // visual clustering, nestable
  modules:  FBModule[];   // collapsible sub-systems (expand inline or drill down)
  notes:    FBNote[];     // kind: 'note'|'decision'|'assumption'|'risk', targetType: 'node'|'edge'|'module'|'project'
  metadata: { classDefs: Record<string,string>, unsupported: string[], schema: number };
}
```

---

## Subsystem Module Map

All modules reside cleanly within [`flowblocks.html`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html):

| Module / Namespace | Code Location | Responsibility |
|---|---|---|
| **Depth Engine** (`FB.depth`) | [L1171–1336](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1171-L1336) | Pure algorithm computing block Z-elevation and fade across 4 modes: `flat`, `layers`, `impact`, and `diff`. |
| **Parser** (`FB.parseMermaid`) | [L1354–1630](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1354-L1630) | Flowchart tokenizer & parser; builds GraphIR, recovers from malformed lines, maps syntax errors to line numbers. |
| **Serializer** (`FB.serialize`) | [L1631–1722](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1631-L1722) | Converts GraphIR back to standard Mermaid text with subgraph nesting and line maps. |
| **Reconciler** (`FB.reconcile`) | [L1723–1789](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1723-L1789) | Re-aligns freshly parsed graphs against existing state so coordinates, custom types, notes, and module links survive code edits. |
| **Layered Layout** (`FB.layout`) | [L1985–2296](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1985-L2296) | Sugiyama-lite DAG layout: DFS cycle breaking, longest-path layering, barycentric crossing reduction, and coordinate assignment. |
| **Semantic Diff** (`FB.diff`) | [L2297–2358](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2297-L2358) | Deterministic graph diffing engine comparing snapshots (added, modified, deleted, moved). |
| **AI Operations** (`FB.applyOp`) | [L2359–2519](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2359-L2519) | Schema validator and transaction executor for LLM operations. Guarantees invalid ops never corrupt GraphIR. |
| **Linter / Analysis** (`FB.analyze`)| [L2520–2551](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2520-L2551) | Deterministic architectural analysis (Tarjan SCC loops, SPOF hubs, orphans, unlabeled edges). |
| **Store** (`Store`) | [L3084–3169](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3084-L3169) | State owner: snapshot undo/redo, version lineage, debounced IndexedDB persistence ([`DB.put`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2880)). |
| **2D Canvas** (`Canvas`) | [L3170–5575](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3170-L5575) | Direct manipulation engine: gesture recognition, isolated block dragging, port attachment, magnetic repulsion. |
| **Mermaid Editor** (`MM`) | [L6172–6294](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L6172-L6294) | Text editor panel with error line highlighting and bidirectional selection synchronization. |
| **3D View** (`View3D`) | [L7783–8754](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7783-L8754) | Lazy-loaded Three.js WebGL renderer; particle flow on edges, orbital controls, 2D↔3D morph, and GLB export. |
| **Binary GLB Generator** (`FB.glb`)| [L8668–8754](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L8668-L8754) | Handcrafted zero-dependency binary glTF 2.0 serializer embedding scene geometry and canvas textures. |

---

## Non-Obvious Design Decisions & Citations

1. **Z is View-State Only**:
   [`FB.depth`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1173) explicitly comments: *“Z is view state only: nothing here is written to GraphIR or Mermaid.”* This ensures switching between 2D and 3D never modifies diagram coordinates or pollutes text exports.
2. **Zero-Byte Overhead Lazy 3D**:
   [`View3D.load()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7804) injects CDN script tags for Three.js and Anime.js only when the user clicks the 3D button. The 2D canvas starts instantaneously without WebGL library weight.
3. **Transaction-Wrapped Continuous Gestures**:
   During dragging or panning, [`Store.begin()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3115) records the base state once, mutates coordinates in-place for 60fps performance, and creates exactly one undo entry on [`Store.end()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3116).
4. **Isolated DOM Drag Performance**:
   Direct manipulation updates the dragged element transform and attached edge paths directly via `requestAnimationFrame` ([`Canvas.updateDrag`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3780)) rather than triggering full diagram re-renders.

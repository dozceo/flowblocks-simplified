# ADR-002: GraphIR as Authoritative Single Source of Truth

## Context
Diagramming tools typically treat either canvas coordinates (pixels, visual bounding boxes) or markup text (Mermaid, PlantUML) as the master format. Treating canvas coordinates as primary destroys text portability; treating Mermaid as primary causes loss of layout coordinates, custom status values, owners, and attached architectural notes upon every edit.

## Decision
Establish [`GraphIR`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1128) as the sole authoritative data model. Mermaid is strictly treated as an import/export interchange syntax. 
1. The Parser translates Mermaid into GraphIR ([`FB.parseMermaid`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1603)).
2. The Reconciler merges newly parsed structures back into existing GraphIR ([`FB.reconcile`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1727)), matching by `mermaidId` or connection endpoints to preserve internal IDs, positions (`x, y`), tags, owners, and attached notes.
3. The Serializer produces deterministic Mermaid text ([`FB.serialize`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1639)).

## Consequences

### Positive
- **Lossless Bidirectional Sync**: Users can switch back and forth between editing raw Mermaid text and dragging visual canvas nodes without losing coordinates or rich metadata.
- **Architectural Depth**: Enables attaching rich system semantics (service status, decisions, risks, ownership) that Mermaid syntax cannot natively encode.

### Negative / Trade-offs
- Requires a reconciliation algorithm (`FB.reconcile`) to handle renaming and structural restructuring without generating duplicate entities.

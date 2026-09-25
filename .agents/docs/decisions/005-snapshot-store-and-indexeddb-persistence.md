# ADR-005: Snapshot-Based Undo Store and IndexedDB Persistence

## Context
Complex graph editing involves both high-frequency interactions (dragging nodes, resizing, panning) and structural mutations (reconnecting edges, importing Mermaid files, applying AI proposals). Granular command-pattern undo implementations frequently suffer from edge-case state drift, broken inversions, and high code complexity. Furthermore, local diagram changes must survive browser reloads without requiring user login or backend servers.

## Decision
1. **Snapshot-Based Undo Stack**: Implement [`Store`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3087) using full JSON snapshot stacks capped at 150 entries ([line 3107](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3107)).
2. **Interaction Transactions**: Continuous gestures (dragging, tweening) call [`Store.begin()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3115) to capture the base state, mutate coordinates in-place during the gesture for 60fps responsiveness, and commit a single undo entry on [`Store.end()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3116).
3. **Dual History Model**: Differentiate between short-term undo/redo and long-term named versions ([`Store.saveVersion`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3138)). Automatic snapshots are saved prior to imports and AI transformations.
4. **Debounced IndexedDB Storage**: Persist the entire project record asynchronously via [`DB.put`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2880) debounced at 400ms, with an in-memory `Map` fallback if IndexedDB is disabled in the browser environment.

## Consequences

### Positive
- **Guaranteed Consistency**: Rollbacks and redos are immune to operation-inversion bugs because the entire graph snapshot is restored atomically.
- **Audit Trail & AI Safety**: Every destructive operation (Mermaid import, AI plan execution) creates an automatic snapshot, allowing one-click rollback.
- **Silent Persistence**: Changes persist in the background without UI blocking or manual save prompts.

### Negative / Trade-offs
- Snapshot serialization incurs minor memory overhead per undo step, mitigated by compact GraphIR JSON representation and a strict 150-entry cap.

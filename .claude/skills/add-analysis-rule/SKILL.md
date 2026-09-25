---
name: add-analysis-rule
description: Step-by-step workflow for adding static structural analysis rules and system linting to FlowBlocks
---

# Adding an Analysis Rule in FlowBlocks

## When to Use This Skill
Use this skill when introducing a new automated architectural analysis check, linter rule, or antipattern detector (e.g., detecting single points of failure, missing fallback routes, circular dependencies, unowned modules, cross-boundary calls).

## Architectural Context
Structural analysis in FlowBlocks is deterministic, pure, and DOM-free. It runs via [`FB.analyze(g)`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2523), inspecting [`GraphIR`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1128) and returning an array of structural findings. Findings are non-blocking suggestions that highlight problem blocks in the canvas and populate the sidebar Analysis tab.

## Finding Schema
Every finding pushed to the `findings` array must conform to:
```typescript
interface Finding {
  kind: string;                     // e.g. 'orphan' | 'deadend' | 'cycle' | 'hub' | 'security'
  severity: 'low' | 'medium' | 'high';
  title: string;                    // Short human-readable headline
  detail: string;                   // Concrete, actionable architectural suggestion
  ids: string[];                    // Node IDs to highlight on click
}
```

## Step-by-Step Implementation

### 1. Identify Inputs & Subgraph Scope
Inside [`FB.analyze = (g) => { ... }`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2523):
- Use `idx = FB.index(g)` to access `Map` lookups (`idx.nodes`, `idx.edges`, `idx.modules`).
- Filter out module containers if inspecting only leaf service nodes:
  ```javascript
  const mods = new Set(g.modules.map((m) => m.nodeId));
  const leaf = g.nodes.filter((n) => !mods.has(n.id));
  ```

### 2. Implement Pure Pattern Detection
Implement the graph traversal or property scan. For example, detecting unowned external dependencies:
```javascript
const unowned = leaf.filter((n) => !n.owner && n.type === 'External API');
if (unowned.length) {
  findings.push({
    kind: 'unowned_external',
    severity: 'medium',
    title: `${unowned.length} unowned external API${unowned.length > 1 ? 's' : ''}`,
    detail: 'External integrations without designated owners introduce compliance and outage risks.',
    ids: unowned.map((n) => n.id)
  });
}
```

### 3. Add Severity & Guidance Standards
- `high`: Critical architecture defects that will likely cause runtime failure or deadlock (e.g., severe bottlenecks, unchecked SPOF hubs).
- `medium`: Incomplete flows, potential leaks, loops without exit conditions, isolated modules.
- `low`: Hygiene, formatting, missing edge labels, duplicate conceptual blocks.

### 4. Verify Highlight & Selection Binding
When the user clicks a finding in the Analysis panel:
- `App.showFinding(finding)` selects the node IDs listed in `finding.ids` on the 2D canvas and pans the camera to frame them. Ensure `ids` contains valid node UUIDs.

## Verification Checklist
1. Load a diagram with the trigger condition.
2. Open Sidebar -> Analysis tab.
3. Verify that the finding card appears with appropriate badge color (`low`=gray, `medium`=orange, `high`=red).
4. Click the finding card; confirm the 2D canvas highlights and focuses directly on the offending blocks.

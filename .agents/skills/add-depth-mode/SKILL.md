---
name: add-depth-mode
description: Step-by-step workflow for adding a new 3D depth computation mode to the Depth Engine and WebGL view
---

# Adding a Depth Mode in FlowBlocks

## When to Use This Skill
Use this skill when introducing a new spatial dimension or visualization layer to the 3D depth view (e.g., latency/performance layering, security trust zones, ownership domains, test coverage height).

## Architectural Context
The Depth Engine ([`FB.depth`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1178)) is pure and DOM-free. It takes `{ nodes, edges, diff }` and returns `{ level: Map<id,number>, fade: Map<id,number>, layers: [], info: string }`.
**Crucial Architectural Rule**: Depth ($Z$) is strictly view state. Nothing computed by the Depth Engine is ever written into [`GraphIR`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1128) or Mermaid syntax.

## Implementation Steps

### 1. Register Mode in `FB.depth.MODES`
In `FB.depth` at [line 1179](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1179):
```javascript
const MODES = ['flat', 'layers', 'impact', 'diff', 'yourMode'];
```

### 2. Implement Pure Depth Logic in `FB.depth.compute`
Inside [`FB.depth.compute(input, mode, opts)`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1271):
- Add a handling branch for `if (res.mode === 'yourMode')`:
  ```javascript
  if (res.mode === 'yourMode') {
    // 1. Calculate numerical elevation level (0..N) for each node id
    for (const n of nodes) {
      const zLevel = calculateZ(n); // e.g. based on n.tags, n.type, or custom metrics
      level.set(n.id, zLevel);
      fade.set(n.id, 1.0); // 0.0 to 1.0 opacity
    }
    // 2. Set informative status summary string
    res.info = `Description of the current depth distribution...`;
    return res;
  }
  ```
- Keep all operations pure and cycle-safe.

### 3. Update 3D HUD & Segmented Switcher
In [`View3D.renderHud()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L8614):
- Add the title mapping for the new mode:
  ```javascript
  H.title.textContent = ({
    flat: 'Flat',
    layers: 'Layers',
    impact: 'Impact',
    diff: 'Diff',
    yourMode: 'Your Mode Title'
  }[this.mode]);
  ```
- In HUD creation (`buildHud` around line 8600), add the button to the segmented control:
  ```javascript
  btn('mode-yourMode', 'Your Mode', () => this.setMode('yourMode'))
  ```

### 4. Adjust Elevation Spacing & Lighting (if needed)
In `View3D.sync()` ([lines 7990–8080](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7990-L8080)):
- `level` maps to 3D world elevation using `View3D.GAP` ($1.6$ units) and `View3D.U` ($0.01$ units/px).
- Verify that edge curves and particle flows adapt cleanly across the calculated floors.

## Verification Checklist
1. Enter 3D mode (`btn-3d` or `3` shortcut).
2. Switch to the new mode using the HUD button or number hotkey.
3. Verify that blocks smoothly interpolate to their new vertical positions via Anime.js springs.
4. Verify that edge routes bend naturally in 3D without clipping through intermediate blocks.
5. Exit back to 2D view (`D` key); ensure 2D canvas positions and GraphIR remain completely unaltered.

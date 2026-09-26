---
name: add-node-shape
description: Step-by-step workflow for adding or modifying node shapes across Parser, Canvas, SVG exporter, and 3D View
---

# Adding a Node Shape in FlowBlocks

## When to Use This Skill
Use this skill when introducing a new node shape to FlowBlocks (e.g., cloud, document, database queue, star) or expanding Mermaid shape syntax support.

## Architectural Context
FlowBlocks supports 14 node shapes ([`FB.SHAPE_NAMES`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1372)). Because FlowBlocks provides lossless round-tripping across Mermaid syntax, 2D Canvas, 2D SVG/PNG exports, and WebGL 3D, any new shape must be implemented across all five layers.

## Step-by-Step Implementation

### 1. Register Shape Syntax & Delimiters
In the parser definitions around [lines 1359–1372](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1359-L1372):
1. Add open/close delimiters to `SHAPES` array. **Important**: Order matters! Place longer/greedy opening delimiters before shorter ones.
2. Register matching brackets in `FB.SHAPE_SYNTAX`:
   ```javascript
   FB.SHAPE_SYNTAX = {
     // ...
     newshape: ['([/', '/])']
   };
   ```
3. `FB.SHAPE_NAMES` is auto-populated from `Object.keys(FB.SHAPE_SYNTAX)`.

### 2. Define Shape Glyph Icon
Add the SVG path for the shape's icon in `SHAPE_GLYPH` and `ICONS` dictionaries (used in Inspector dropdown and Canvas block headers):
```javascript
SHAPE_GLYPH.newshape = 'g_newshape';
ICONS.g_newshape = '...svg path data...';
```

### 3. Update Canvas Sizing & Layout
In [`Canvas.nodeSize(n, isModule, kidCount)`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3232):
- Check whether the new shape requires special pill/rounded horizontal padding (`pill` boolean check at line 3245).
- If asymmetric or slanted, adjust `padX` or `minW` to ensure labels do not clip outside the visual boundary.

### 4. Update 2D Canvas DOM Rendering
In [`Canvas.renderNode(el, n, isModule)`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3500):
- Ensure the container or background SVG path receives the proper CSS class or SVG path geometry (`shape-${n.shape}`).
- Add CSS styling in the `<style>` block around [lines 200–350](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L200-L350) for `.blk[data-shape="newshape"]` (border-radius, clip-path, or SVG polygon).

### 5. Update 2D SVG Exporter
In [`IO.buildSVG()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7614):
- Add SVG element generation at [line 7637](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7637) (e.g., `<polygon>`, `<path>`, or `<rect rx="...">`) for the shape so exported `.svg` and `.png` match the on-screen canvas exactly.

### 6. Update 3D WebGL Geometry
In [`View3D.buildBlockMesh(node, geom)`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L8100):
- Create the 3D geometry corresponding to the shape (e.g., `THREE.CylinderGeometry`, `THREE.BoxGeometry`, or extruded 2D shape using `THREE.Shape` and `THREE.ExtrudeGeometry`).
- Ensure chamfering, vertex normals, and bounding box dimensions match node dimensions `w` and `h`.

## Verification Checklist
1. **Round-Trip Mermaid**: Type the Mermaid shape syntax into the Mermaid editor panel (`MM`); verify node is created with `n.shape === 'newshape'`.
2. **Serialization**: Export or copy Mermaid; verify that serializing GraphIR emits the exact same syntax.
3. **Inspector Selection**: Select node, change shape via Inspector dropdown; verify it updates dynamically.
4. **SVG Export**: Download SVG export; verify vector shape renders cleanly in external viewer.
5. **3D View**: Switch to 3D view (`Space` or `btn-3d`); confirm WebGL mesh renders with correct depth elevation and no z-fighting.

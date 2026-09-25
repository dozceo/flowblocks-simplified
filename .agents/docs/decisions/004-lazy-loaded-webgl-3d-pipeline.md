# ADR-004: Lazy-Loaded WebGL 3D Pipeline & In-House GLB Serializer

## Context
Adding a 3D depth perspective introduces substantial library overhead (Three.js is ~600KB minified; Anime.js is ~40KB; GLTFExporter is an additional package). Bundling or loading these libraries upfront would severely degrade initial page load performance, compromise offline reliability for standard 2D editing, and bloat the zero-build delivery model.

## Decision
1. **Zero-KB 2D Cost via Lazy Loading**: In [`View3D.load()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7804), Three.js r149 and Anime.js v4.5.0 are fetched via CDN script injection only when the user explicitly triggers 3D view (`btn-3d` or keyboard shortcut). If the network is unavailable or WebGL fails, the app degrades gracefully and remains fully operational in 2D.
2. **Ephemeral Z-Coordinate**: Z-depth elevations calculated by [`FB.depth`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1178) exist purely in WebGL scene memory and are never serialized to `GraphIR` or Mermaid.
3. **In-House Binary GLB Serializer**: Rather than loading external GLTF export libraries, FlowBlocks includes a custom, zero-dependency glTF 2.0 binary writer ([`FB.glb`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L8668)) that bakes world transforms directly into vertex buffers and embeds canvas-rendered label textures into standard `.glb` files.

## Consequences

### Positive
- **Instantaneous 2D Boot**: Users who only require 2D canvas editing or Mermaid drafting download zero 3D overhead.
- **Self-Contained 3D Model Export**: Users can export spatial `.glb` files viewable in Apple QuickLook, Blender, or 3D web viewers without depending on external export libraries.
- **Bidirectional Smooth Morphing**: Camera positions and elevations smoothly transition between 2D orthographic bounds and 3D perspective rigs via Anime.js springs.

### Negative / Trade-offs
- First-time activation of 3D mode requires an active internet connection to cache Three.js from the CDN.

# FlowBlocks — Product Overview

> **A Visual Systems IDE, not a diagramming tool.**

Diagramming tools store pixels or presentation drawings. FlowBlocks stores an authoritative system model ([`GraphIR`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1128)) and projects it into three synchronized views: Mermaid text syntax, a direct-manipulation 2D SVG/DOM canvas, and a WebGL 3D depth view. Edit any surface; the model updates, and every view stays in lockstep.

---

## Core Value Proposition

1. **Mermaid In, Mermaid Out, Lossless**:
   Import any Mermaid flowchart or draft one with AI. Edit visually in 2D or 3D. Export back to clean Mermaid text without losing positions, nested submodules, or structural metadata ([`FB.reconcile`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1727)).

2. **System Model, Not Flat Drawings**:
   Nodes carry ownership, operational status (`healthy`, `degraded`, `failing`), tags, and attached notes (decisions, assumptions, risks) ([`FBNote`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1127)).

3. **Zero-Friction Zero-Build Architecture**:
   Delivered as a single, self-contained HTML file ([`flowblocks.html`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html)). Works completely offline after initial load, requires no compilation or local server, and saves directly to browser IndexedDB ([`DB`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2853)).

4. **Multi-Perspective Spatial Reasoning**:
   Switch instantly between flat 2D layout and 3D depth mode ([`FB.depth`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1178)). Inspect architecture floor-by-floor in **Layers** mode, assess failure blast radii via BFS in **Impact** mode, or visually compare changes in **Diff** mode.

---

## Who It's For & Use Cases

| Persona | Primary Workflow | Key Feature Used |
|---|---|---|
| **Software Engineers** | Import architecture from Mermaid code exports; identify SPOFs, loops, and unhandled failure paths. | [`FB.analyze`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2523), Version Diffing |
| **Product Managers & Founders** | Describe flows in plain English to Gemini; generate structured architecture specs teams build against. | [`AI`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L6722) Build Mode, GraphIR JSON |
| **Educators & Students** | Model conceptual and intervention systems; attach assumptions and export slide-ready vector SVGs. | [`IO.exportSVG`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7664), Notes Layer |
| **Technical Writers** | Run static checks (unlabeled connections, dead ends) before publishing documentation. | Structural Linter, Mermaid Sync |
| **System Reviewers & Leads** | Review proposed PR changes or blast radius in 3D without manually tracing code calls. | 3D Impact Mode, GLB Export |

*Note: The default seed project loaded on first run is a student learning intervention flow ([`FB.EXAMPLE`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2628)).*

---

## Non-Functional Guarantees
- **Offline First**: IndexedDB local persistence with zero cloud dependency.
- **Zero 2D Regressions**: Heavy 3D libraries (Three.js r149, Anime.js) lazy-load strictly on demand ([`View3D.load`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7804)); 2D canvas payload remains lightweight.
- **Strict Visual Hierarchy**: Apple Human Interface inspired design tokens, WCAG AA contrast, and zero layout shift.

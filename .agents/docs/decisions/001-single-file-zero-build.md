# ADR-001: Single-File Zero-Build Delivery Architecture

## Context
Traditional web-based architecture tools require complex build toolchains (Node, Vite, Webpack, Babel), multi-megabyte bundle outputs, and local web server execution. This creates installation friction, complicates portability, and prevents users from embedding the tool directly or running it offline from local file systems (`file:///`).

## Decision
Deliver FlowBlocks as a unified, self-contained single HTML file ([`flowblocks.html`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html)) containing all CSS custom properties, DOM structure, SVG icons, and vanilla ES6+ logic. Eliminate all build pipelines, bundlers, and package dependencies from the distribution artifact.

## Consequences

### Positive
- **Instant Portability**: The entire IDE can be shared via email, USB, or cloned locally and opened with a single double-click.
- **Offline Capability**: No internet connectivity is required to render diagrams, edit Mermaid, use the 2D canvas, or persist systems locally.
- **Zero Build Friction**: No `npm install`, zero version mismatches, zero transpile delays.

### Negative / Trade-offs
- **Namespace Management**: Without ES module bundlers, code must be carefully organized under namespaces (`FB.*`, `Canvas`, `View3D`, `Store`).
- **File Length**: Single file is large (~8,900 lines), requiring clear section banners and disciplined functional boundaries.

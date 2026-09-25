# ADR-006: Apple HIG Design System Tokens & Progressive Decluttering

## Context
Initial iterations of FlowBlocks exhibited canvas visual clutter: competing saturated colors, arbitrary hex values scattered across stylesheets, high-degree nodes producing fan-in edge tangles, and poor contrast ratios when toggling dark mode. In dense architecture graphs (20–100+ nodes), cognitive load was high, and diagram readability suffered.

## Decision
Adopt an Apple Human Interface inspired design token architecture with progressive disclosure and strict rendering budgets (backfilled from optimization phases 1–4):
1. **Semantic Token Hierarchy**: Replace all hardcoded hex codes with semantic CSS custom properties ([lines 14–105](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L14-L105)) defining window background (`--window`), canvas background (`--canvas`), surface cards (`--surface`), labels (`--label` through `--label-4`), separators, and system tints (`--accent`, `--green`, `--red`, `--indigo`).
2. **Theme Compartmentalization**: Define system, light, and dark modes solely by swapping variable definitions under `:root` and `@media (prefers-color-scheme: dark)`, achieving WCAG AA contrast compliance automatically.
3. **Progressive Disclosure & Decluttering**:
   - At standard level-of-detail (LOD), show $\le 2$ visual elements per node (label + subtle status indicator). Show full metadata (mermaidId, degree, owner, tags) only upon hover or selection.
   - Activate focus mode dimming (0.10 opacity on non-1-hop neighborhood) when an individual block is selected.
   - Maintain $\ge 12\text{px}$ port spacing on node edges and activate magnetic repulsion to prevent overlapping blocks ([`Canvas.runMagneticRepulsion`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L4200)).
4. **Compositor Performance**:
   - Zero `backdrop-filter: blur` over the active canvas to eliminate expensive compositing passes.
   - Selection rings render via pseudo-element opacity transitions (`::after`) rather than animated `box-shadow`.

## Consequences

### Positive
- **High Readability on Complex Systems**: Diagrams with 50+ services remain clean, legible, and visually balanced.
- **Flawless Dark Mode Support**: Zero color inversion glitches or unreadable text when switching between light and dark OS themes.
- **Stable 60 FPS Canvas**: Rendering performance maintained during rapid zoom, pan, and dragging operations.

### Negative / Trade-offs
- Developers must strictly use semantic CSS variables; ad-hoc inline hex colors are forbidden.

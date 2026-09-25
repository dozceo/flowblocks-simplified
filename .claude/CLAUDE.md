# FlowBlocks — Claude Code Project Brief

## What This Project Is
FlowBlocks is a Visual Systems IDE (not a diagramming tool) built as a zero-build, offline-capable single HTML file. Rather than storing drawing pixels, FlowBlocks maintains an authoritative system model ([`GraphIR`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1128)) and synchronizes it losslessly across multiple representations: Mermaid text syntax, a direct-manipulation 2D SVG/DOM canvas, and a lazy-loaded WebGL 3D depth view. Changes in any surface reconcile deterministically into GraphIR and reflect across all views.

## Tech Stack
- **Architecture**: Single-file application (`flowblocks.html`) combining semantic HTML5, Apple HIG design tokens in CSS3, and ES6+ vanilla JavaScript.
- **Frameworks**: Zero frontend frameworks (no React, Vue, Svelte, or bundlers).
- **Core Libraries**: Vanilla JS for DOM-free core logic.
- **Lazy-Loaded 3D**: Three.js r149 (`three.min.js`) and Anime.js v4.5.0 loaded asynchronously via CDN strictly on first entry into 3D view ([`View3D.load()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7804)); 0 KB cost to 2D editing path.
- **Persistence**: IndexedDB database `flowblocks` (`projects` store) via [`DB`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2853) with in-memory fallback; `localStorage` for [`Settings`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2744) and [`ChatStore`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2885).
- **AI Engine**: Direct client-side integration with Google Gemini (`gemini-2.5-flash` default) via Generative Language REST API ([`GeminiAdapter`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2985)).
- **3D Export**: Handcrafted binary glTF 2.0 (`.glb`) generator ([`FB.glb`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L8668)) with baked world transforms and embedded PNG textures.

## Entry Points
- [`flowblocks.html`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html): Entire application (styles, DOM structure, logic, and boot sequence).
- [`boot()`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L8812): Main bootstrap invoked on `DOMContentLoaded` ([line 8902](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L8902)). Initializes Canvas, MM, AI, Palette, binds keyboard handlers, and loads the last active project or seed example.

## Build, Run, and Test Commands
- **Run**: Open `flowblocks.html` directly in any modern browser (`Start-Process .\flowblocks.html`), or serve via a lightweight HTTP server:
  ```powershell
  python -m http.server 8000
  # or
  npx serve .
  ```
- **Build**: None. Zero build step, zero bundling, zero transpilation.
- **Validate Syntax**: Validate JavaScript syntax of the embedded script:
  ```powershell
  $c = [System.IO.File]::ReadAllText("$PWD\flowblocks.html", [System.Text.Encoding]::UTF8); if ($c -match '(?s)<script>(.*?)</script>') { [System.IO.File]::WriteAllText("$PWD\temp_chk.js", $matches[1], [System.Text.Encoding]::UTF8); node --check temp_chk.js; Remove-Item temp_chk.js }
  ```

## Coding Conventions & Namespaces
- **Namespaces**:
  - `FB.*`: Pure, DOM-free algorithmic logic ([`FB.depth`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1178), [`FB.parseMermaid`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1603), [`FB.serialize`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1639), [`FB.reconcile`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1727), [`FB.layout`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1990), [`FB.diff`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2300), [`FB.applyOp`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2379), [`FB.analyze`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2523), [`FB.glb`](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L8668)).
  - `Store`: State manager for GraphIR, version history, undo/redo stacks, and debounced persistence ([line 3087](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3087)).
  - `Canvas`: Direct-manipulation 2D canvas, isolated drag, edge routing, decluttering ([line 3213](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3213)).
  - `View3D`: WebGL Three.js view adapter and depth visualizer ([line 7789](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7789)).
  - `MM`: Debounced Mermaid editor and two-way cursor selection coordinator ([line 6172](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L6172)).
  - `Inspector`: Right-hand contextual attribute editor ([line 6295](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L6295)).
  - `AI`: Gemini interaction modes: Ask, Plan (diff proposal), Build ([line 6722](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L6722)).
  - `IO`: Multi-format import/export (Mermaid, GraphIR JSON, SVG, PNG, GLB) ([line 7604](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7604)).
  - `Palette`: Quick command palette and fuzzy search ([line 7480](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7480)).
  - `Sheets`: Modal presentation dialogs ([line 7201](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L7201)).
- **DOM Helpers**: Lightweight standard functions: `$` for `querySelector`, `$$` for `querySelectorAll`, and `h(tag, attrs, ...children)` for declarative hyperscript DOM node construction ([lines 2642–2655](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L2642-L2655)).
- **Error Handling & Logging**:
  - Non-crashing error policy: logging must never throw (`FB.log(level, msg, data)` at [line 1137](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L1137)).
  - User feedback via non-intrusive toasts (`Toast.show(msg, 'ok'|'warn'|'error')`).
  - Graph mutations executed safely: invalid mutations abort and roll back draft without altering live state (`Store.commit` at [line 3104](file:///c:/Users/dlprh/Desktop/DASH/MY%20WORKS/flowblocks%20simplfied/flowblocks.html#L3104)).

## Hard Constraints
1. **Single-File Delivery**: The entire application lives in `flowblocks.html`. Do not split into runtime build outputs unless specifically requested.
2. **Pure DOM-Free Core**: Everything in the core calculation pipeline (`FB.depth`, `FB.parseMermaid`, `FB.serialize`, `FB.reconcile`, `FB.layout`, `FB.diff`, `FB.applyOp`, `FB.analyze`) must remain strictly free of DOM references, `window`, or `document`.
3. **GraphIR Authoritative Authority**: Mermaid text is an interchange format, not the source of truth. 2D positions (`x, y`) and 3D elevations (`z`) are view-state projections. Rich properties (`type`, `status`, `notes`, `tags`, `owner`) must be preserved during edits.
4. **Zero 2D Regressions from 3D**: Heavy 3D libraries (Three.js, Anime.js) must load on demand. The 2D canvas must never depend on WebGL availability.
5. **Design System Tokens**: Use Apple HIG semantic variables (`--window`, `--canvas`, `--surface`, `--accent`, `--fill`, `--sep`, etc.). Never introduce hardcoded hex colors into component logic.

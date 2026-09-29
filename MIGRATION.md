> **Historical (pre-migration).** This describes the first milestone, when React hosted the legacy editor in an iframe. That iframe editor has since been replaced by the native React editor — see `docs/react-rebuild/MIGRATION-ROADMAP.md` and `AGENTS.md`.

# FlowBlocks migration audit

## Baseline and approach

The behavioral source is `flowblocks.html` (single file, approximately 12,500 source lines). `landingpage.html` is a separate animated product page. This audit was written before changing either application. The first React milestone hosts the original editor document unchanged in an isolated frame; React owns routing and new account pages. The old file remains available as the comparison baseline.

## Existing application

| Area | Existing implementation |
| --- | --- |
| UI regions | Toolbar; left navigator tabs (Structure, Mermaid, Modules, Versions, Memory, Chat); center SVG/DOM canvas with overlays, zoom, minimap and AI dock; right inspector; project home; dialogs, menus, toasts and command palette. |
| Authoritative state | `GraphIR`: project metadata, board, nodes, edges, groups, modules, notes and metadata. `Store` owns graph, version snapshots, undo/redo, revisions, viewport records and persistence. `UI` holds selection, mode, context, viewport and transient workspace flags. |
| Persistence | IndexedDB `flowblocks` v2 stores `projects` and `projectVersions`; in-memory fallback. `flowblocks-memory` stores AI memory. `fb.settings`, `fb.chat.*`, `fb.memory.*` use localStorage. Gemini key uses sessionStorage by default, optionally localStorage if Remember key is enabled. |
| Globals | Top-level `FB`, `Settings`, `DB`, `ChatStore`, `Store`, `UI`, `Canvas`, `MM`, `Inspector`, `AI`, `Sheets`, `Palette`, `IO`, `Home`, `View3D`, plus helpers. They are document-scoped and intentionally isolated from React. |
| Events | `boot()` registers document keyboard/click/keyup, window blur/beforeunload/error/rejection, media query and toolbar/sidebar handlers. Canvas and 3D register pointer, wheel, keyboard, resize and context-menu behavior. |
| Mermaid | `FB.parseMermaid` parses flowchart syntax into GraphIR; `FB.serialize` emits Mermaid. `FB.reconcile` preserves IDs, positions, rich properties, modules and notes when text changes. `MM` debounces edits and syncs canvas selection and text. |
| Graph manipulation | `FB.applyOp`, diff, layout, depth and analysis are DOM-free core operations. `Store.commit` drafts a mutation, records undo and persists. Canvas handles node/edge DOM and SVG rendering, ports, layout, drag, zoom, pan, multi-select, resize, minimap and decluttering. |
| Modules and notes | Modules are GraphIR entries linked to node IDs, with nested navigation through `UI.ctx` and breadcrumbs. Notes include note, decision, assumption and risk kinds attached to graph targets. |
| Versions | Named and automatic snapshots, comparison/diff, restore, undo and redo. Version blobs are separated into IndexedDB `projectVersions`. |
| AI | Client-side Gemini REST adapter; Ask, Plan and Build modes, scoped context, proposal review, chat history and memory. This currently sends a user-supplied Gemini key from the browser. Privileged AI proxying remains future Firebase work. |
| 3D | `View3D` lazily loads Three.js r149 and Anime.js on first use; renders Flat, Layers, Impact and Diff; supports orbit, pan, zoom, module flight, snapshot and GLB export. 2D does not depend on WebGL. |
| Navigation | Original document switches between project home and editor without URL changes. The landing page links directly to `flowblocks.html`. React routes will add URL navigation without replacing internal module navigation. |
| Shortcuts | Document-level `onKey` plus Canvas and 3D keys implement command palette, search, save version, selection/edit commands, layout, zoom, 3D and navigation. They must keep focus inside the editor frame. |
| Dialogs | Native `dialog` for sheets and palette; context menus and toast region are built dynamically. |
| Responsive | Existing breakpoints at 1180, 900 and 720px collapse or overlay sidebars and reduce 3D HUD density; landing page has additional mobile breakpoints. Toolbar/dialog reachability needs validation on narrow touch screens. |
| Demo versus live | Landing page animations, sample graph scenes, prompt playbook and capability showcases are demonstrations. The editor's local projects, graph editing, Mermaid, versions, notes, import/export and 3D are real. Gemini calls are real when a key is supplied. Firebase login, cloud sync and billing do not exist yet. |

## React boundary for milestone one

`src/services/projectState.js` defines the persisted shape and splits it from transient workspace state. The legacy IndexedDB data is kept in place so users retain projects on the same origin. React does not write legacy records yet. A frame bridge reports project selection and route changes, but GraphIR and rendering remain owned by the existing editor until component extraction can be tested against parity.

## Deferred Firebase work

No Firebase persistence or privileged Cloud Function calls are enabled in this milestone. Authentication, Firestore schema/security rules, migration of local projects, AI proxying, Hosting deployment and usage metering require separate integration and validation. Client environment variables are public configuration only; service credentials must stay server-side.

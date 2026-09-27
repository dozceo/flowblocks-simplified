# FlowBlocks UI Audit

Scope: the live workspace as users actually experience it — the toolbar/panels/dialogs rendered inside `flowblocks.html` (loaded via `LegacyFrame` at `/legacy/flowblocks.html`) plus the React shell chrome around it (`LandingPage`, `LoginPage`, `DashboardPage`, `EditorPage`, `ShellPage`). No UI has been changed to produce this document. Line numbers refer to `flowblocks.html` on `migration/react-v1` unless a `src/...` path is given.

## 0. Load-bearing finding before anything else

**The React shell ↔ iframe bridge is not implemented on the iframe side, so several things the shell believes are working are actually silent no-ops:**

- `LegacyFrame.jsx` posts `{type:'config', aiEnabled}` and listens for `ready`/`home`/`dirty`/`snapshot` messages. `flowblocks.html` has **no `message` event listener at all** (verified: no `addEventListener('message'` anywhere in the file). Consequence: **the AI entitlement gate does not exist in the running app.** Every user — free or paid — sees the full, ungated Ask/Plan/Build AI dock. This directly contradicts the brief's "AI mode should only appear when the user has an AI-capable entitlement" requirement, and it's not a design gap, it's a wiring gap.
- `EditorPage.jsx` computes a rich sync status (`Saved`, `Saving…`, `Saved locally • sync pending`, `Conflict`, `Error`) and passes it to `LegacyFrame` as `saveStatus`, intending to post it into the iframe. Since nothing inside the iframe listens, **this status is never shown anywhere.** The only save indicator a user ever sees is the legacy app's own internal `#save-state` span (`flowblocks.html:1128`, driven by local IndexedDB writes, `setSaveState()` at `flowblocks.html:7997`), which knows nothing about Firestore/cloud sync.
- Net effect: there are **two independent, disconnected save-status systems** today, and the one the brief's "SAVE STATUS" section is really about (cloud sync) is invisible. Any redesign of the save-status indicator has to start by wiring this bridge, not just restyling a badge.

This should be treated as a P0 fix, independent of and prior to the visual/IA work below.

## 1. Control inventory

Classification key: **CORE** (used constantly, must stay one click away) · **CONTEXTUAL** (only relevant given a selection/mode, should not be always-visible) · **ADVANCED** (real but infrequent, belongs one level down) · **DUPLICATE** (same capability reachable elsewhere) · **EXPERIMENTAL** (dev/stress/debug tooling leaking into user-facing surfaces) · **AI-ONLY** (should respect the entitlement gate once it exists) · **REMOVE** (no longer earns its pixel).

### 1.1 Top toolbar (`flowblocks.html:1121-1154`)

| Control | id | Class |
|---|---|---|
| All projects | `#btn-home` | CORE |
| Toggle sidebar | `#btn-sidebar` | CORE |
| Project name (editable input) | `#proj-name` | CORE |
| Save state text (local only, see §0) | `#save-state` | CORE (but currently wrong data) |
| Search blocks (⌘F) | `#btn-search` | CORE |
| Undo / Redo | `#btn-undo` / `#btn-redo` | CORE |
| Save version (⌘S) | `#btn-version` | CORE |
| Compare versions | `#btn-compare` | ADVANCED |
| Layout (dropdown: auto layout, declutter, groups→modules, spacing, direction, arrow style) | `#btn-layout` | ADVANCED — also fully present in Command Palette (10407-10440) → **DUPLICATE** |
| Magnet (toggle magnetic repulsion) | `#btn-magnet` | ADVANCED — same action also in Settings dialog as "Declutter Now" (10206) and in Command Palette → **DUPLICATE** |
| Edit/Resize mode (E) | `#btn-edit-mode` | CONTEXTUAL (only meaningful with a selection) |
| Groups → Modules | `#btn-groups-to-modules` | ADVANCED — same action inside Layout dropdown → **DUPLICATE** |
| 3D view (D) | `#btn-3d` | CORE (it's a primary mode switch, not a toggle buried in a row of icon buttons) |
| Export (dropdown: Mermaid/SVG/PNG/JSON/backup/3D snapshot/GLB, plus an **Import** section in the same menu) | `#btn-export` | mixed — see §1.7, this single button hides two unrelated concerns (export vs. import) |
| Keyboard shortcuts | `#btn-help` | ADVANCED |
| Settings (opens the kitchen-sink dialog, §1.8) | `#btn-settings` | CORE entry point, but see §1.8 for what's actually inside |
| Toggle inspector | `#btn-inspector` | CORE |

12 icon buttons plus 2 dropdown-menu buttons in one unbroken row, with no visual grouping beyond thin separators (`.tb-sep`). This is the toolbar's central problem: undo/redo, layout, magnet, edit-mode, groups→modules, 3D, and export are all rendered at identical visual weight, so nothing tells a first-time user which of these 12 buttons matter today versus once a month.

### 1.2 Left sidebar tabs (`flowblocks.html:1158-1186`)

| Tab | Contents | Class |
|---|---|---|
| Structure | Tree/outline view of nodes+modules | CORE |
| Mermaid | Full Mermaid source editor, scope toggle (This module / Whole project), copy button, sync status line ("In sync with the canvas") | CORE for anyone who thinks in text, but should be one tab among equals, not mixed in with debug-adjacent tabs |
| Modules | Module browser | CORE |
| Versions | Version history list | CORE |
| Memory | AI memory list (search, semantic search toggle) — this is the **same** memory manager embedded a second time inside the Settings dialog (§1.8) | **DUPLICATE** |
| Chat | AI chat thread | this is really part of "AI mode," not a permanent sidebar tab — **CONTEXTUAL/AI-ONLY** |

6 tabs in one segmented row is already tight; two of them (Memory, Chat) are AI-mode concerns bolted onto a sidebar that's otherwise about graph structure. This is the clearest structural collision with the brief's BUILD/STRUCTURE/AI split: today "Structure," "Mermaid," and "Modules" (STRUCTURE-mode) sit in the exact same tab strip as "Memory" and "Chat" (AI-mode).

### 1.3 Canvas floating controls

| Control | id/selector | Class |
|---|---|---|
| Zoom out / percentage / zoom in / fit to screen | `#zoom-out`, `#zoom-pct`, `#zoom-in`, `#zoom-fit` | CORE |
| Canvas font size dec/inc + popover trigger | `#font-dec`, `#font-size-btn`, `#font-inc` | ADVANCED — genuinely a typography control, not a zoom control, but visually grouped with zoom by a single separator |
| Minimap | `#minimap` | CORE |
| Selection context bar (appears on node/multi-select: add-connected, add note, duplicate, open/expand module or create-module, edit-size, scale menu, align menu, "Ask AI," "more" overflow) — `flowblocks.html:8434-8449` | CONTEXTUAL — this is the single best-executed contextual-UI pattern already in the app; it appears only on selection and disappears otherwise. Worth preserving as the model for the rest of the redesign. |
| "More" overflow menu on a single selected node (rename, add-connected, edit-size, scale, repel, group, align×5, explain-with-AI, delete) — `8472-8503` | ADVANCED, reachable from the context bar |
| Empty-canvas state: "Paste Mermaid" / "Describe with AI" / "Start blank" + "load the example flowchart" link | CORE (first-run only) |
| Empty-module state: "Add block" | CONTEXTUAL |
| Module breadcrumbs (`#crumbs`) | CONTEXTUAL |

### 1.4 AI dock (`flowblocks.html:1233-1249`)

Floating bar, bottom-center: Ask/Plan/Build segmented mode switch, a context chip (`#ai-ctx`), a textarea, and a send button. This is the one AI entry point that should survive as-is once gated by entitlement — it's already restrained (compare to the native React rewrite's `AIComposer.tsx`, which is a near-identical, slightly more polished version of the same idea). **AI-ONLY**, and today **ungated** (§0).

### 1.5 Right Inspector (`flowblocks.html:8902` onward)

Context-switches its entire contents based on selection (node / edge / group / multi-select / version-preview / nothing-selected → project overview). This is CORE and already correctly contextual — it's the toolbar and sidebar that don't follow its example. Contains per-type property forms plus a shared color-swatch row (7 theme presets + custom picker) reused across node/edge/group — fine as-is.

### 1.6 Home / project screen (`flowblocks.html:1257-1273`, card menu `10859-10866`)

"Open file…" / "New project" buttons, a project grid with thumbnail previews, and a per-card "⋯" menu (Open, Duplicate, Delete…). Straightforward, CORE. One redundancy: "Open file…" here duplicates the same file-open path reachable from the New Project dialog's "Open file" tile (§1.8) and from the toolbar's Export-menu Import section — **DUPLICATE**, three entry points to the same file picker.

### 1.7 Export/Import toolbar menu (`flowblocks.html:12473-12481`)

One button, two unrelated menus glued together with a separator: **Export** (Copy Mermaid, Download .mmd, SVG, PNG, GraphIR JSON, Complete backup JSON, plus 3D snapshot/GLB when in 3D) then **Import** (Paste Mermaid, Open file, Restore complete backup, Import module bundle, Generate with AI). Every one of these actions is *also* in the Command Palette (§1.9), and "Complete backup" export/import is *also* a pair of buttons inside the Settings dialog (§1.8). **This is the single most duplicated capability in the app** — three independent surfaces (toolbar menu, command palette, settings dialog) for JSON backup export/import alone. **DUPLICATE**, consolidate to one place (Project menu).

### 1.8 Settings dialog (`Sheets.settings`, `flowblocks.html:10142-10314`)

This is a kitchen-sink dialog with at least nine unrelated concerns stacked in one scrolling column:

1. Appearance (light/dark/auto)
2. Interface text size (4-way segmented)
3. Canvas font size (slider + number field + 5 presets)
4. Text justification in boxes (5-way segmented)
5. Box width/padding auto-fit (3-way segmented)
6. Arrow style (2-way segmented)
7. Magnetic repulsion toggle + a "Declutter Now" button — **DUPLICATE** of the toolbar's Magnet button and the palette's "Declutter" command
8. "Reset all styling" (destructive, clears every custom color project-wide) with no undo mentioned in the dialog copy
9. A **full AI chat/memory manager embedded inline**: memory list with per-item scope (project/global) and source (auto/pinned) tags, remove buttons, an add-memory form with a scope selector, and two destructive buttons ("Clear project chat history," "Clear all memories") — this is a **complete duplicate** of the sidebar's Memory tab (§1.2)
10. Gemini API key field + "remember key" checkbox + model string field + "Test connection" button — **AI-ONLY**, arguably shouldn't live in general Settings at all
11. "Complete Workspace Backup & Restore" — **DUPLICATE** of the toolbar Export menu

Everything from #7 onward is ADVANCED or AI-ONLY material sharing one dialog with #1-6, which are genuine, frequently-touched appearance preferences. This dialog is the clearest single candidate for the brief's "move into Settings/Labs" instruction — except it's already *called* Settings, so the fix here is splitting it into Settings (appearance, typography) vs. AI (key/model/memory) vs. Project (backup/restore), not moving it into Settings, since it's already there and overloaded.

### 1.9 Command Palette (`Palette.commands()`, `flowblocks.html:10396-10485`)

~70 flat commands under a light "section" label (Commands/Blocks/Modules/Notes), unfiltered by relevance or frequency. Notable findings:

- **Six stress-test data generators are shipped in the user-facing command palette**: "Stress demo: 200 branching," "Stress: 2,000 chain," "Stress: 2,000 branching," "Stress: 5,000 mixed," "Stress: 10,000 chain," "Stress: 10,000 modular" (`10421-10426`). These are unmistakably developer/perf-testing tools (they generate synthetic large graphs), sitting in the same list a new user searches to find "Add block." **EXPERIMENTAL → REMOVE from the palette** (keep behind a dev-only flag or a Labs panel if still needed for internal testing).
- 9 near-identical "Layout: *" entries (Smart Auto, Layered Flow, Compact Tree, Radial, Swimlanes, Module overview, Clustered network, Grid/pack, plus Cancel) exposed as flat palette commands in addition to the toolbar Layout dropdown — **DUPLICATE**, and arguably ADVANCED enough that most shouldn't be in the top-level palette at all.
- 3D commands (depth mode ×4, atmosphere ×3, toggle motion, toggle orbit, snapshot, GLB export) are only actionable when `View3D.on`, but that's an `ok:` filter at read time — fine functionally, just confirms 3D controls are properly gated by mode, unlike AI.
- AI commands ("Ask AI," "Explain selection," "Improve diagram," "Find problems," "Generate with AI," "Manage AI memory," "Clear AI chat history") are mixed into the same flat list with no AI section header and, per §0, are not gated by entitlement at all.
- Canvas text-alignment has *five* separate palette entries (Auto/Left/Center/Right/Justify) that duplicate the Inspector's and context-bar's align menus.

### 1.10 3D view HUD (`View3D.buildHud`, `flowblocks.html:12134-12191`)

When 3D is active: a depth-mode segmented control (Flat/Layers/Impact/Diff, keys 1-4), an actions toolbar (Fit, pause motion, idle orbit, a gear that reveals a preferences panel, PNG snapshot, GLB export, back-to-2D), a preferences panel (layer-gap slider, particle-speed slider, plate-opacity slider, lighting 2-way segmented, atmosphere 3-way segmented), and — already fully built, contrary to `state.md`'s note that "Presentation Tour Mode" is only "in progress" — a **complete tour playback transport**: prev/play-pause/next, a scrub bar, and a speed segmented control (0.5×/1×/2×). This whole HUD is well-scoped and correctly appears only inside 3D mode — CONTEXTUAL done right. Only issue: it's dense (control count roughly matches the 2D toolbar) and would benefit from the same "actions vs. preferences" split it already half-has (prefs panel is collapsed by default — good).

### 1.11 Other dialogs (all via the shared `#sheet` `<dialog>`, `Sheets` object, `10096-10391`)

- **Save version**: name + description + an auto-computed diff summary since the last manual version. CORE, well-scoped.
- **Compare versions**: two selects (From/To). ADVANCED, well-scoped.
- **Import Mermaid**: textarea + file picker + "Load example." One of at least 3 ways to reach a file-open dialog (see §1.6). CORE action, redundant entry point.
- **Generate with AI**: single textarea + Generate button. AI-ONLY, fine as its own dialog, but functionally overlaps the AI dock's Build mode — two different UI shapes for "describe a system and get a graph."
- **New Project**: 4-tile choice grid (Blank/Paste Mermaid/Describe with AI/Open file) + a template gallery below. CORE, reasonable.
- **Keyboard shortcuts**: static reference list. ADVANCED/help, fine as a dialog.

### 1.12 Toasts (`#toasts`, `flowblocks.html:1277`)

Standard transient notifications. No issues found.

### 1.13 React shell chrome (outside the iframe)

- `LandingPage`, `LoginPage` — marketing/auth, out of scope for workspace IA.
- `DashboardPage.jsx` — project list header (brand mark, user email, Billing link, Settings link, Log out), "New project" primary button, per-project row actions (Rename/Duplicate/Delete, each a separate always-visible button rather than an overflow menu). Functionally fine; visually it's plain unstyled-looking HTML (inline-ish class names, no design tokens visible in the file) — likely the least-polished screen in the whole product today.
- `EditorPage.jsx` — no visible header of its own; it's 100% the iframe plus an invisible sync-status bridge that doesn't work (§0) and a `sync-alert` div that only renders on error.
- `ShellPage.jsx` (`/settings`, `/billing`) — two plain pages with inline styles (`style={{...}}` literals rather than the design-token CSS the rest of the brief assumes), each with its own back-to-workspace link. Functionally correct (Razorpay checkout flow, entitlement display), visually the roughest surface in the product.

## 2. Proposed navigation hierarchy (not yet implemented)

The brief's BUILD / STRUCTURE / AI split maps cleanly onto what already exists, with one caveat: today's sidebar mixes STRUCTURE tabs (Structure, Mermaid, Modules, Versions) with AI tabs (Memory, Chat) in one tab strip, and the AI dock is a separate floating surface layered on top of all of it. Recommended shape:

- **BUILD** (default toolbar row): select/add/connect implicit in canvas interaction, undo/redo, save version. Everything else currently in the toolbar's "layout" cluster (auto-layout, declutter, groups→modules, edit-mode) moves to a **Project menu** or stays one click down behind a single "Arrange" button instead of 5 separate icon buttons.
- **STRUCTURE** (sidebar, entitlement-independent): Structure, Mermaid, Modules, Versions — unchanged, minus Memory/Chat.
- **AI** (its own mode, entitlement-gated once §0 is fixed): the floating AI dock (Ask/Plan/Build) plus what are today the sidebar's Memory and Chat tabs, folded into one AI panel that only renders when `aiEnabled` is actually true. Free users see no AI mode button at all, not a disabled one.
- **3D** stays a separate full-mode switch (already true today via `#btn-3d`), not a toolbar toggle among equals — this matches how it already behaves (it replaces the canvas, it isn't an overlay).

## 3. Save status

Cannot be meaningfully redesigned as a visual restyle alone — see §0. The real work is: (a) implement the `message` listener in `flowblocks.html` so it actually receives `config`/`load`/`save-status` and emits `ready`/`dirty`/`snapshot`/`home`, (b) once wired, replace the toolbar's plain-text `#save-state` span with a single indicator that reflects the *cloud* status (`Saved` / `Saving…` / `Local changes` / `Synced` / `Syncing…` / `Sync failed` / `Offline`) rather than only local-IndexedDB state, (c) make it clickable to reveal details, per the brief. Do not add a second, competing status element — replace, don't stack.

## 4. Unresolved UX problems (not solved by this document)

1. The postMessage bridge gap (§0) blocks AI entitlement gating and real save-status — this is functional, not visual, and should be fixed before any toolbar restyle ships, or the restyle will be gating a button that was never actually gated.
2. Triple-duplicated export/import (toolbar menu, command palette, Settings dialog) — needs one owner (proposed: Project menu) before the other two are deleted, not just visually hidden.
3. The Settings dialog conflates appearance, AI credentials, and destructive project-wide actions ("Reset all styling," "Clear all memories") in one scroll — a misclick risk, not just a clutter problem.
4. Six stress-test generators in the production command palette are a real risk if a non-technical user fat-fingers "Stress: 10,000 modular" and locks up the canvas — this should be fixed regardless of the broader redesign timeline.
5. `DashboardPage`/`ShellPage` visual quality lags noticeably behind the legacy editor's own design-token system; a BUILD/STRUCTURE/AI redesign of the editor toolbar will look inconsistent sitting under this shell until those pages adopt the same tokens.
6. No native context menu (right-click) exists on canvas/nodes/edges today — all secondary actions route through the selection context-bar's "more" button or the command palette. Not necessarily wrong, but worth an explicit decision rather than an oversight before adding new controls.

## 5. Regression checklist (for whenever changes are made against this inventory)

- [ ] Every toolbar button in §1.1 still reachable (directly or via Project/View menu) after consolidation
- [ ] Command palette still resolves all non-experimental commands from §1.9 after stress-test entries are removed
- [ ] Undo/redo, save version, and the selection context-bar continue to work unchanged (highest-traffic paths)
- [ ] AI dock does not render at all for a profile with `canUseAI(profile.plan) === false`, once §0 is fixed — verify with an actual free-plan account, not just a disabled button
- [ ] Settings dialog split does not lose the "Reset all styling" or "Clear all memories" actions — relocate, don't drop
- [ ] 3D HUD unaffected (it's already well-scoped; avoid touching it in the same pass as the 2D toolbar)
- [ ] Mermaid tab's scope toggle (This module / Whole project) and sync-status line still present after any sidebar tab restructuring
- [ ] Project rename (toolbar input) and Dashboard's per-row rename remain two genuinely different actions (one renames the open project, one renames from the list) — do not accidentally merge or remove either
- [ ] Responsive breakpoints noted in prior migration audit (1180/900/720px) re-tested after any toolbar/sidebar layout change

## 6. What this document does not do

No UI has been removed, moved, or restyled. No onboarding flow, no GitHub integration, no change to `FB.*` core graph behavior. This is the inventory gate the brief asked for before any of that begins.

# Legacy behavior freeze

Per the migration rule in `MIGRATION-ROADMAP.md`: **the legacy editor is the behavioral source of
truth until parity is demonstrated, and it is not edited for unrelated reasons during the
migration.** This file is the freeze declaration and points at where the behavior is actually
documented, rather than re-deriving an inventory `UI-AUDIT.md` and
`FLOWBLOCKS-REPO-MASTER-AUDIT.md` already did thoroughly.

## Which file is frozen

`public/legacy/flowblocks.html` (13,106 lines) and `public/legacy/landingpage.html`. **Not** the
root `flowblocks.html`/`landingpage.html` — those have already drifted (see master audit Part 16,
"Duplication / legacy"; a diff at the time of this migration's Phase 0 showed the root copy missing
the GitHub-import auto-Mermaid handoff, the `opened` postMessage signal, and repo-source rendering
in the Inspector/group panel that the served copy has). Do not "fix" the root copy under the
assumption it's canonical — confirm against `LegacyFrame.jsx`'s `src` first, every time, since a
future commit could re-diverge them again.

## Where the inventory lives

- **`UI-AUDIT.md`** — toolbar/panel/dialog/settings inventory, editor UI map, keyboard shortcuts.
- **`FLOWBLOCKS-REPO-MASTER-AUDIT.md`** — the full repository map: feature inventory (Part 3), UX
  map (Part 4), state architecture (Part 5), GraphIR data model (Part 6, superseded in detail by
  `GRAPHIR-CONTRACT.md` in this folder), persistence (Part 7), Firebase/backend (Part 8), AI
  architecture (Part 9), 3D system (Part 10), UI system (Part 11), keyboard/command system (Part
  12), responsive/mobile (Part 13), feature status matrix (Part 14), hidden/forgotten features
  (Part 15), duplication/legacy (Part 16), dead code (Part 17).
- **`GRAPHIR-CONTRACT.md`** (this folder) — the GraphIR shape contract specifically, with the
  legacy line numbers each ported module came from.
- **`INTERACTION-CONTRACT.md`** (this folder) — the must-preserve interaction/keyboard/workflow
  list, condensed from master audit Parts 4/12/13 into what a React component must not break.

## What "frozen" means in practice

1. A change to `public/legacy/flowblocks.html` that isn't a deliberate, documented behavior change
   (e.g. a security fix) is out of scope for this migration's commits. Extraction (Phase 1) reads
   from it; it does not write to it.
2. Every extraction into `src/core/graph/**` carries a header comment naming its legacy line range
   (as of the commit that extracted it) and is checked against the legacy engine by
   `tests/core/parity.test.mjs` / `tests/core/geometry.parity.test.mjs`. If the legacy file is ever
   deliberately changed, the affected parity tests will fail on the next run — that's the freeze
   working as a tripwire, not a false alarm to silence.
3. Retirement (`MIGRATION-ROADMAP.md` Phase 36) happened only after its feature-parity checklist
   passed in full. The runtime editor route and the `postMessage` bridge are gone. The
   `/legacy/:projectId` route redirects to the native editor, and `LegacyFrame.jsx` now only hosts
   the static landing page. `public/legacy/flowblocks.html` itself is kept, unmodified, as this
   freeze's reference: the parity-test oracle and the source of the generated editor stylesheet.

## Screenshot / browser evidence

- **Side-by-side comparison** in headless Chrome, of the legacy editor (its own iframe, fed over the
  real bridge protocol) and the native editor on the same graph:
  - element geometry matched at 1440, 1024 and 390px, light and dark;
  - palette, Settings and menu screenshots, and the 3D Layers view, were pixel-identical.
- **Repeatable interaction checks**: `tests/e2e/` (`npm run test:e2e`).
- See `INTERACTION-CONTRACT.md` → "Verified in a real browser" and `PRODUCT-PARITY.md`.

# FlowBlocks React migration

The original working application remains in `flowblocks.html`. The Vite application serves a copy at `public/legacy/flowblocks.html` inside a React route while keeping its graph and rendering engines intact. See [MIGRATION.md](MIGRATION.md) for the audit and boundaries.

## Run

```sh
npm install
npm run dev
```

Open the URL printed by Vite. `npm run build` creates `dist/` for Firebase Hosting.

## Routes

- `/`: original animated landing page
- `/app`: local project dashboard
- `/app/:projectId`: local project editor
- `/login`, `/settings`, `/billing`: shell pages awaiting Firebase integration

## Parity checklist

Compare each item in the original `flowblocks.html` and the Vite `/app` route on the same browser origin:

1. Open the seeded project; create, rename, duplicate, delete, reopen a project; refresh and confirm IndexedDB persistence.
2. Add, rename, move, resize, connect, multi-select and delete blocks. Check undo/redo, layout, fit, minimap, pan and zoom.
3. Paste and edit Mermaid in both module and whole-project scopes; confirm labels, shapes, connections, positions and rich properties survive round trips.
4. Create nested modules, enter and exit via breadcrumbs, collapse and expand, and convert a group to a module.
5. Add each note kind (note, decision, assumption, risk) to a block; edit and reopen it.
6. Save versions, compare, restore, and undo a restore. Check version persistence after reload.
7. Open 3D and exercise Flat, Layers, Impact, Diff, orbit, pan, zoom, module entry, snapshot and GLB export; return to 2D.
8. Test Ask, Plan and Build with a user-supplied Gemini key, including proposal review and chat history. No application secret should be bundled.
9. Test command palette, search, save, edit mode, layout, 3D, delete, zoom and navigation keyboard shortcuts with focus inside the editor.
10. Import/export Mermaid, JSON, SVG and PNG; check complete backup and module bundle handling.
11. At 1440, 900, 720 and 390px widths, check toolbar, sidebars, dialogs, canvas, touch targets and WebGL resize. Check reduced-motion preference and keyboard focus.
12. From the landing page, open the app. From the editor, return to all projects. Refresh `/app/:projectId` directly and verify it loads the same project. Check `/login`, `/settings`, `/billing` and an unknown route.

## Known scope

Firebase authentication, Firestore sync, Cloud Functions, billing and account settings are deferred. The editor remains a self-contained document; its React component extraction and automated visual parity tests are the next migration steps. The original and the Vite app share local data only when hosted on the same origin, since browser storage is origin-specific.

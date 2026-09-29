# FlowBlocks — Autonomous Loop Board

Living task board for autonomous engineering sessions. Update after every task.
Status vocabulary: IMPLEMENTED · TESTED LOCALLY · EMULATOR VERIFIED · BUILD VERIFIED · REQUIRES LIVE VERIFICATION.

## Current Goal

Close the dependability holes in systems already advertised (entitlements, persistence, CI,
billing UX), then keep hardening the native React editor that replaced the iframe.

## System Health (last run: 2026-09-29)

| Check | Command | Result |
|---|---|---|
| Graph core parity + store + conflict + version storage | `npm run test:core` | 39/39 pass |
| Client regression + plan drift | `npm run test:client` | 4/4 pass |
| Functions (GitHub analyzer) | `npm run test:functions` | 18/18 pass |
| Firestore rules (emulator) | `npm run test:rules:isolated` | 10/10 pass |
| Service ↔ rules integration (emulators) | `npm run test:integration` | 7/7 pass |
| Browser E2E (headless Chrome) | `npm run test:e2e` | 19/19 pass |
| Production build | `npm run build` | passes; entry 54 kB, vendor-firebase 559 kB, vendor-react 261 kB, editor 353 kB (lazy) |

## High Priority Queue

- **P1 — `aiGateway` abuse limits.** Monthly counter only; no payload-size cap or burst limit.
  Cost-abuse vector. Verify: functions unit test.
- **P1 — Snapshot documents are unbounded per project.** An honest client prunes to 25 auto +
  plan named cap, but a hostile one can write any number of 900 KB snapshot docs. Needs a
  server-side cleanup/cap (Cloud Function) — rules can't count documents.

## Medium Priority Queue

- P2 — Client-trusted `nodeCount`/`nodeEdgeCount`/`versionCount` in rules. Rules can't parse
  `serializedState`; needs a Cloud Function integrity check (flag, don't silently revert).
- P2 — Per-feature error boundaries around the editor subtree (Phase 28).
- P2 — Tell users chat + memory stay on this device (product copy).
- P2 — Analytics events list (brief §25/§26) — privacy-safe `track()` coverage.
- P2 — `vendor-firebase` (559 kB) loads on the landing page for signed-out visitors.

## Low Priority Queue

- P3 — Legacy `test-clone.mjs` / `test-layout.mjs` / `test-scale.mjs` overlap with `tests/core`;
  retire once CI runs `test:core`.
- P3 — Coupon stub exported from `functions/index.js`.

## Completed This Session

1. **Checkpointed the native-editor migration** (3 commits) + fixed a racy E2E test.
   TESTED LOCALLY · BUILD VERIFIED.
2. **Server-enforced Free project cap on every creation path** (`d07f0a4`): rules require a paired
   `projectQuota/{uid}` increment; service reserves/releases in its transactions; backfill script.
   EMULATOR VERIFIED · REQUIRES LIVE VERIFICATION.
3. **CI runs every suite** (`2e8ff63`): core/client/functions + emulator job (rules, integration)
   + E2E job. Fixed `test-clone.mjs` on CRLF checkouts; plan-limit drift test (client ↔ functions ↔
   rules). TESTED LOCALLY (workflow not yet run on GitHub).
4. **Live profile** (`caeaaa0`): `users/{uid}` listener, so webhook plan changes reach open
   sessions. EMULATOR VERIFIED.
5. **Cloud-conflict resolution** (`b45b084`): ConflictSheet (review diff; keep device / load cloud /
   save as new / export / later), losing side kept as recovery snapshot. Also fixed a data-loss bug:
   version-only changes never triggered autosave. EMULATOR + BROWSER VERIFIED.
6. **Route-level code splitting** (`e1087c3`): entry 1,311 kB → 54 kB (+ cached vendor chunks);
   analytics lazy. BUILD VERIFIED · production preview smoke-tested.
7. **Agent docs match reality** (`4620329`): AGENTS.md / .claude/CLAUDE.md / README / MIGRATION.
8. **Version snapshots out of the project document** (`61d9ec3`): `projects/{id}/versions/{vid}`,
   same-transaction writes, hydrate on load, lazy legacy migration, version union on conflict.
   A >1 MB project that previously could not sync now round-trips. EMULATOR VERIFIED.

## Blocked

- **BLOCKED-EXTERNAL — deploy this session's persistence/entitlement changes (all together):**
  1. `npm run build && firebase deploy --only hosting,firestore:rules` in **one** command — the
     new client writes `projectQuota/{uid}` and `projects/{id}/versions/*`, which the old rules
     deny, and the new rules require the quota write that old clients don't make. Old cached tabs
     can still open/save; they can't create projects until reloaded.
  2. `cd functions && node scripts/backfill-project-quota.mjs` (dry run), then `--write`.
     Needs `gcloud auth application-default login` and `GOOGLE_CLOUD_PROJECT=flowblockss`.
  3. Smoke test on production: create 3 projects on a Free account (4th → upgrade sheet); save a
     named version, reload, restore it; open the same project in two tabs, edit both → conflict sheet.
- BLOCKED-EXTERNAL — GitHub App Setup URL confirmation (see `GITHUB-SESSION-HANDOFF.md`).
- BLOCKED-EXTERNAL — live Razorpay webhook / `aiGateway` secret verification (audit Part 23).
- BLOCKED-EXTERNAL — first GitHub Actions run of the new CI jobs (push required).

## Regressions Found

- None introduced. Pre-existing, fixed: racy E2E test; `test-clone.mjs` failing on CRLF; version
  saves not autosaved; "keep local" would have dropped cloud-only versions (fixed before shipping).

## Technical Debt Discovered

- Legacy quota counters are client-seeded until the backfill runs.
- `test:rules` (non-isolated) assumes an emulator already on :8080; prefer `test:rules:isolated`.
- Snapshot docs: no server-side cap (see High queue).
- `EditorPage.jsx` holds the persistence state machine inline (~150 lines of refs); a
  `useProjectPersistence` hook would make it testable without a browser.

## Next Candidate Task

`aiGateway` payload-size + burst limits (functions/ai.js), with a unit test.

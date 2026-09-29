# FlowBlocks — Autonomous Loop Board

Living task board for autonomous engineering sessions. Update after every task.
Status vocabulary: IMPLEMENTED · TESTED LOCALLY · EMULATOR VERIFIED · BUILD VERIFIED · REQUIRES LIVE VERIFICATION.

## Current Goal

Close the dependability holes in systems already advertised (entitlements, persistence, CI,
billing UX), then keep hardening the native React editor that replaced the iframe.

## System Health (last run: 2026-09-29)

| Check | Command | Result |
|---|---|---|
| Graph core parity (vs legacy HTML) | `npm run test:core` | 30/30 pass |
| Client regression | `npm run test:client` | 2/2 pass |
| Functions (GitHub analyzer) | `npm run test:functions` | 18/18 pass |
| Firestore rules (emulator) | `npm run test:rules:isolated` | 9/9 pass |
| Service ↔ rules integration (emulators) | `npm run test:integration` | 3/3 pass |
| Browser E2E (headless Chrome) | `npm run test:e2e` | 15/15 pass |
| Production build | `npm run build` | passes; main chunk 1.3 MB (see queue) |

## High Priority Queue

- **P1 — CI runs none of the real suites.** `.github/workflows/ci.yml` runs the three legacy
  `test-*.mjs` scripts + build only. Impact: rules/core/functions can regress silently. Risk: low.
  Verify: workflow YAML review + local run of the same commands.
- **P1 — Plan limits duplicated in 3 places** (client `entitlements.js`, `functions/plans.js`,
  `firestore.rules` literals). Add a drift test. Risk: low. Verify: unit test.
- **P1 — Profile plan not live in an open session.** Plan changes (webhook) don't reach the open
  editor/dashboard until reload. Verify: emulator/integration or unit.
- **P1 — Real cloud-conflict screen** (Review / Keep local / Load cloud / Export local) instead of
  a toast. Risk: medium (persistence). Verify: E2E + store tests.
- **P1 — Main bundle 1.3 MB.** Route-level code splitting (editor, admin, billing, landing).
  Verify: build output sizes + E2E.
- **P1 — Stale agent docs.** `AGENTS.md` / `.claude/CLAUDE.md` still describe a single-file,
  no-framework app. Verify: review.
- **P1 — Version snapshots inside the project document** (1 MB ceiling). Design
  `projects/{id}/versions/{versionId}` with legacy compatibility. Risk: medium-high.

## Medium Priority Queue

- P2 — Client-trusted `nodeCount`/`nodeEdgeCount`/`versionCount` in rules. Rules can't parse
  `serializedState`; needs a Cloud Function integrity check (flag, don't silently revert).
- P2 — Per-feature error boundaries around the editor subtree (Phase 28).
- P2 — `aiGateway` payload-size / burst rate limiting beyond the monthly counter.
- P2 — Tell users chat + memory stay on this device (product copy).
- P2 — Analytics events list (brief §25/§26) — privacy-safe `track()` coverage.

## Low Priority Queue

- P3 — Legacy `test-clone.mjs` / `test-layout.mjs` / `test-scale.mjs` overlap with `tests/core`;
  retire once CI runs `test:core`.
- P3 — Coupon stub exported from `functions/index.js`.

## Completed This Session

1. **Checkpointed the native-editor migration** (3 commits: core engine + parity harness; native
   editor replacing the iframe; docs). Fixed a racy E2E test (Rich Memory form autofocus).
   TESTED LOCALLY (core 30, client 2, functions 18, e2e 15) · BUILD VERIFIED.
2. **Server-enforced Free project cap on every creation path** (`d07f0a4`). Rules require a paired
   `projectQuota/{uid}` increment on create; service reserves/releases slots in its transactions;
   dashboard create/duplicate/import + GitHub import + Mermaid paste share it.
   EMULATOR VERIFIED (rules 9/9, integration 3/3) · BUILD VERIFIED · REQUIRES LIVE VERIFICATION.

## Blocked

- **BLOCKED-EXTERNAL — deploy the project-cap change, in this order:**
  1. `npm run build && firebase deploy --only hosting` (new client writes the quota counter).
  2. `firebase deploy --only firestore:rules` (old cached clients can't create projects after
     this — they get the new bundle on reload).
  3. `cd functions && node scripts/backfill-project-quota.mjs` (dry run), then `--write`.
     Needs `gcloud auth application-default login` and `GOOGLE_CLOUD_PROJECT=flowblockss`.
- BLOCKED-EXTERNAL — GitHub App Setup URL confirmation (see `GITHUB-SESSION-HANDOFF.md`).
- BLOCKED-EXTERNAL — live Razorpay webhook / `aiGateway` secret verification (audit Part 23).

## Regressions Found

- None introduced. Pre-existing: E2E "Rich Memory attach" failed deterministically — test race,
  fixed in the test (product behavior correct).

## Technical Debt Discovered

- `getCountFromServer` seeding of legacy quota counters is client-trusted until the backfill runs.
- `test:rules` (non-isolated) assumes an emulator already on :8080; prefer `test:rules:isolated`.

## Next Candidate Task

CI: run test:core, test:client, test:functions, rules + integration (emulators, Java) on push.

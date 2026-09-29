# FlowBlocks — Autonomous Loop Board

This is the living task board for autonomous engineering sessions. Update it after every task.

Status vocabulary:
- IMPLEMENTED
- TESTED LOCALLY
- EMULATOR VERIFIED
- BUILD VERIFIED
- REQUIRES LIVE VERIFICATION

## Current Goal

1. Close the dependability holes in systems already advertised: entitlements, persistence, CI and
   billing UX.
2. Keep hardening the native React editor that replaced the iframe: resilience, responsiveness,
   observability and performance.

## System Health (last run: 2026-09-29)

| Check | Command | Result |
|---|---|---|
| Graph core parity + store + conflict + version storage + autosave | `npm run test:core` | 50/50 pass |
| Client regression + plan drift + repo hygiene + telemetry | `npm run test:client` | 9/9 pass |
| Functions (GitHub analyzer, AI request limits, project audit) | `npm run test:functions` | 27/27 pass |
| Firestore rules (emulator) | `npm run test:rules:isolated` | 10/10 pass |
| Service ↔ rules integration (Auth + Firestore emulators) | `npm run test:integration` | 7/7 pass |
| Integrity triggers (Functions + Firestore emulators) | `npm run test:triggers` | 4/4 checks pass |
| Browser E2E: editor shell, sheets, boundaries, real EditorPage | `npm run test:e2e` | 26/26 pass |
| Production build | `npm run build` | passes |

Build chunks:

| Chunk | Size |
|---|---|
| Entry | 54 kB |
| vendor-firebase | 559 kB |
| vendor-react | 261 kB |
| Editor (lazy) | 353 kB |

## High Priority Queue

(empty: every P0 and P1 item found so far is done or blocked on an external step)

## Medium Priority Queue

- **P2 — `vendor-firebase` (559 kB) loads on the landing page for signed-out visitors.**
  - Why: `AuthProvider` imports Firebase statically.
  - Fix: load it dynamically after first paint.
  - Risk: Google `signInWithPopup` must still run inside the click's user activation (preload on
    idle).
- **P2 — Performance baseline (brief §28).** No recorded numbers yet. Measure these at 100, 500
  and 1,000 nodes:
  - initial render
  - layout
  - Mermaid reconcile
  - save serialization

  Then record the numbers here.
- **P2 — `adminSetUserPlan` can diverge from Razorpay.**
  - The admin comp grant doesn't mark `planSource`.
  - A later webhook can silently override it.
- **P2 — Admin email hardcoded** in `functions/admin.js` + `AdminRoute.jsx`. Move it to a param or a
  custom claim.
- **P2 — Mobile toolbar.** At 375px the title and save status crowd the toolbar, and the toolbar
  scrolls horizontally.

## Low Priority Queue

- P3 — Legacy `test-clone.mjs` / `test-layout.mjs` / `test-scale.mjs` overlap with `tests/core`.
  Retire them once CI has been green on `test:core` for a while.
- P3 — Coupon stub exported from `functions/index.js`.
- P3 — `getCloudProject` in the page-harness fake returns the `openAs` helper field (test-only).

## Completed This Session

Checkpoint, CI and developer experience:

1. **Checkpointed the native-editor migration** (3 commits) and fixed a racy E2E test.
   TESTED LOCALLY · BUILD VERIFIED.
2. **CI runs every suite** (`2e8ff63`, `e15f09d`):
   - main job: core, client and functions
   - emulator job: rules, integration and triggers
   - E2E job
   - also: `test-clone.mjs` fixed for CRLF checkouts, plus the plan-limit drift test.

   TESTED LOCALLY (the workflow has not yet run on GitHub).
3. **Agent docs match reality** (`4620329`): AGENTS.md, `.claude/CLAUDE.md`, README and MIGRATION.

Entitlements and billing:

4. **Server-enforced Free project cap** on every creation path (`d07f0a4`). EMULATOR VERIFIED.
5. **Live profile** (`caeaaa0`): webhook plan changes reach open sessions. EMULATOR VERIFIED.
6. **`aiGateway` hardening** (`1237fd4`):
   - 400k-char payload cap
   - history and role normalization
   - 20 requests per 60 s burst limit on every plan
   - the upgrade sheet opens only on the real allowance limit

   TESTED LOCALLY.

Persistence and data integrity:

7. **Cloud-conflict resolution** (`b45b084`) + fixed version-only changes never autosaving.
   EMULATOR + BROWSER VERIFIED.
8. **Version snapshots out of the project document** (`61d9ec3`): a project over 1 MB that could not
   sync now round-trips, with version union on conflict. EMULATOR VERIFIED.
9. **Project integrity triggers** (`e15f09d`):
   - flags client-reported counts that don't match the stored state (`integrityFlags`)
   - garbage-collects unreferenced snapshot docs
   - cleans up snapshots on project delete

   EMULATOR VERIFIED.
10. **Autosave extracted into a tested controller** (`01c34a2`). It no longer re-writes an unchanged
    project on exit. The page-level E2E runs the real EditorPage against a fake cloud.
    TESTED LOCALLY.

Editor resilience and UX:

11. **Route-level code splitting** (`e1087c3`): the entry chunk went from 1,311 kB to 54 kB.
    BUILD VERIFIED.
12. **Per-feature error boundaries** (`049011c`): a crash in one editor area no longer takes down
    the app, and an editor-level fallback offers export. BROWSER VERIFIED.
13. **Narrow-screen drawers** (`662a205`): on phones the canvas is visible; the panels open as
    drawers. Also: the E2E harness now uses the production stylesheet stack, and a repo hygiene
    test was added. BROWSER VERIFIED.
14. **Privacy-safe telemetry** (`9b331ac`):
    - save_failed, save_conflict, conflict_resolved
    - feature_crash, ai_error, plan_limit
    - project_open, frontend_error

    Only allowlisted numbers and enum tokens are sent. TESTED LOCALLY.
15. **Chat and memory "stored on this device" notice** (`db08ee3`).

## Blocked

**BLOCKED-EXTERNAL — deploy this session's changes, in this order:**

1. `cd functions && npm ci && cd .. && firebase deploy --only functions`. This ships `aiGateway`
   limits, `projectAuditTrigger`, `versionSnapshotGc` and the metering burst fields. It is safe
   before the client ships: the triggers only flag, or delete snapshot docs nothing references.
2. `npm run build && firebase deploy --only hosting,firestore:rules`, in **one** command.
   - The new client writes `projectQuota/{uid}` and `projects/{id}/versions/*`, which the old
     rules deny.
   - The new rules require the quota write that old clients don't make.
   - Old cached tabs can still open and save; they can't create projects until reloaded.
3. Backfill the quota counters: run `cd functions && node scripts/backfill-project-quota.mjs`
   as a dry run first, then again with `--write`. Needs `gcloud auth application-default login`
   and `GOOGLE_CLOUD_PROJECT=flowblockss`.
4. Smoke-test production:
   - Free account: create 3 projects; the 4th opens the upgrade sheet.
   - Save a named version, reload, then restore it.
   - Open one project in two tabs, edit both; the conflict sheet appears.
   - Send 21 AI requests in under a minute; the 21st says "try again in a minute", with no upsell.

Other external blockers:

- GitHub App Setup URL confirmation (see `GITHUB-SESSION-HANDOFF.md`).
- Live Razorpay webhook and `aiGateway` secret verification (audit Part 23).
- First GitHub Actions run of the new CI jobs (needs a push).

## Regressions Found

- None introduced by this session's changes. One bug came from this session's own tooling and
  was fixed: a cp1252 byte written by an edit script.
- Pre-existing issues found and fixed:
  - racy E2E test
  - `test-clone.mjs` failing on CRLF checkouts
  - version saves not autosaved
  - "keep local" would have dropped cloud-only versions
  - the E2E harness used a different stylesheet stack than production
  - Gemini-side 429 showed an upgrade upsell
  - redundant save on every editor exit

## Technical Debt Discovered

- Legacy quota counters are client-seeded until the backfill runs.
- `test:rules` (non-isolated) assumes an emulator is already on :8080; prefer
  `test:rules:isolated`.
- Snapshot docs are bounded only by `versionSnapshotGc` (referenced ids). A hostile client can
  still list many versions in metadata, and `integrityFlags` doesn't cover that yet.

## Next Candidate Task

Performance baseline for the core engine at 100, 500 and 1,000 nodes (brief §28), recorded here.
Then defer Firebase off the landing page.

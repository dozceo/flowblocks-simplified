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
| Graph core parity + store + conflict + version storage + autosave + codec + security | `npm run test:core` | 59/59 pass |
| Client regression + plan drift + repo hygiene + telemetry | `npm run test:client` | 9/9 pass |
| Functions (GitHub analyzer + install claims, AI limits, project audit, plans) | `npm run test:functions` | 33/33 pass |
| Firestore rules (emulator) | `npm run test:rules:isolated` | 10/10 pass |
| Service ↔ rules integration (Auth + Firestore emulators) | `npm run test:integration` | 8/8 pass |
| Integrity triggers (Functions + Firestore emulators) | `npm run test:triggers` | 4/4 checks pass |
| Comp grants vs billing events (Firestore emulator) | `npm run test:billing` | 5/5 checks pass |
| Admin 2FA attempts (Firestore emulator) | `npm run test:admin` | 4/4 checks pass |
| Whole app: production build + emulators + Chrome | `npm run test:app` | 9/9 checks pass |
| Browser E2E: editor shell, sheets, boundaries, real EditorPage | `npm run test:e2e` | 27/27 pass |
| Production build | `npm run build` | passes |

Build chunks:

| Chunk | Size |
|---|---|
| Entry (preloads only vendor-react) | 54 kB |
| vendor-react | 261 kB |
| vendor-firebase (after first paint) | 617 kB |
| Editor (lazy) | 357 kB |

Performance baselines are in `docs/PERFORMANCE.md`. Commands: `npm run bench:core` and
`npm run bench:editor -- --prod`.

## High Priority Queue

(empty: every P0 and P1 item found so far is done or blocked on an external step)

## Medium Priority Queue

- **P2 — Max plan practical ceiling.**
  - The limit: a gzip-encoded state must fit 850 KB, roughly 8 MB of JSON (about 20k blocks).
  - Max is advertised as unlimited, so either document the ceiling or chunk very large graphs.
- **P2 — Real-GPU frame timing.** Headless numbers are software-raster. The drag at 500 blocks
  should be measured on real hardware before optimizing the canvas.
- **P2 — Hostile snapshot metadata.** A hostile client can list many `snapshotStored` versions in
  metadata and upload a doc for each. `versionSnapshotGc` only removes unreferenced docs. It could
  cap the count per project.

## Low Priority Queue

- P3 — Legacy `test-clone.mjs` / `test-layout.mjs` / `test-scale.mjs` overlap with `tests/core`.
  Retire them once CI has been green on `test:core` for a while.
- P3 — Coupon stub exported from `functions/index.js`.
  - It is harmless: it always returns "not active".
  - Removing it deletes a deployed function, so it's a deploy-time decision.
- P3 — The two landing page copies differ intentionally: the root copy links the standalone
  `flowblocks.html`, `public/legacy/` links `/app`. Document this in AGENTS.md.
- P3 — The frozen legacy HTML still has the O(M·E·N) `moduleIO`. It is the parity oracle and is
  never modified; the standalone offline app inherits the slowness.

## Completed This Session

Checkpoint, CI and developer experience:

1. **Checkpointed the native-editor migration** (3 commits) and fixed a racy E2E test.
2. **CI runs every suite** (`2e8ff63`, `e15f09d`, `dc02921`, `51a58d3`). The emulator job now runs:
   - rules
   - integration
   - triggers
   - billing
   - whole-app smoke

   TESTED LOCALLY (the workflow has not yet run on GitHub).
3. **Agent docs match reality** (`4620329`, `9b331ac`).
4. **Performance baselines** (`3f1003c`, `c059bee`):
   - Fixed `analyze`: 16.6 s → 4 ms at 1,000 blocks.
   - Added a core benchmark, a browser benchmark and complexity guards.

Entitlements and billing:

5. **Server-enforced Free project cap** on every creation path (`d07f0a4`). EMULATOR VERIFIED.
6. **Live profile** (`caeaaa0`). EMULATOR VERIFIED.
7. **`aiGateway` hardening** (`1237fd4`): payload cap, burst limit, and the upgrade sheet only on
   the real allowance limit. TESTED LOCALLY.
8. **Admin comp grants vs Razorpay** (`51a58d3`): `compPlan` + `effectivePlan`. Webhooks,
   cancellations and halts never override a comp, and revoking falls back to the paid tier.
   EMULATOR VERIFIED.
9. **Pro-limit projects fit in the cloud** (`157398a`, `e056a87`): gzip `gz1:` encoding for large
   states and for version snapshot docs. EMULATOR VERIFIED at 6,000 elements.

Persistence and data integrity:

10. **Cloud-conflict resolution** (`b45b084`), plus version-only changes now autosave.
    EMULATOR + BROWSER VERIFIED.
11. **Version snapshots out of the project document** (`61d9ec3`). EMULATOR VERIFIED.
12. **Project integrity triggers** (`e15f09d`). EMULATOR VERIFIED.
13. **Autosave extracted into a tested controller**, plus a page-level E2E (`01c34a2`).

Security:

14. **Admin email no longer in the client bundle.** The server decides admin access via the
    `ADMIN_EMAILS` param (`40f96e4`). BUILD VERIFIED: no address in `dist/`.
15. **External links: only http(s)/mailto are ever stored or opened** (`f9fe11a`). This covers
    memory, bundles and repo sources. Also pinned the chat markdown sink with hostile-input tests.
16. **GitHub installation takeover closed** (`6d45b1f`):
    - The install callback trusted `installation_id` from the URL.
    - It now refuses installations linked to another account, and ones not created or updated
      during this flow.
    - Full fix pending: GitHub OAuth verification (see Blocked).
17. **Admin 2FA** (`0f616cd`):
    - reset had no attempt limit
    - verify's lockout was racy
    - codes were replayable

    Now one transactional attempt function handles all three. EMULATOR VERIFIED.
18. **The legacy editor is no longer deployed**, and security and cache headers were added
    (`0b8b792`). The removal is BUILD VERIFIED; the headers REQUIRE LIVE VERIFICATION.
19. **Modals trap focus**, and editor shortcuts can't edit the graph behind a modal (`3f1d276`).
    BROWSER VERIFIED; the test fails without the fix.

Editor and app UX:

16. **Route-level code splitting** (`e1087c3`), and Firebase moved off the first-paint path
    (`dc02921`).
17. **Per-feature error boundaries** (`049011c`). BROWSER VERIFIED.
18. **Narrow-screen drawers** (`662a205`), the toolbar title no longer overlaps (`2471f66`), and the
    dashboard actions wrap on phones (`2d07973`). BROWSER VERIFIED.
19. **Privacy-safe telemetry** (`9b331ac`), plus a notice that chat and memory are stored on this
    device only (`db08ee3`).

## Blocked

**⚠ DO NOT `git push` this branch until the deploy pipeline can ship the backend.**

`.github/workflows/deploy.yml` auto-deploys on every push to `migration/react-v1`. It used to
deploy **hosting only**. The branch is now well ahead of `origin`, and its client depends on the new
Firestore rules and functions, so a hosting-only deploy would break project creation and versioned
saves in production.

The workflow now deploys rules and functions **first**, and hosting only if that succeeds (no
`--force`, so it never deletes a function). The hosting service account (from
`firebase init hosting:github`) probably lacks the roles for that step, in which case the step
fails and nothing ships (fail-safe). Before pushing, pick one:

- **Grant `FIREBASE_SERVICE_ACCOUNT_FLOWBLOCKSS` these roles:**
  - Firebase Rules Admin
  - Cloud Functions Admin
  - Service Account User
  - Secret Manager Secret Accessor
  - Artifact Registry Writer
  - Cloud Build Editor
- **Or run steps 1–2 below by hand first**, then push.

**BLOCKED-EXTERNAL — deploy this session's changes, in this order:**

1. Deploy the functions: `cd functions && npm ci && cd .. && firebase deploy --only functions`.
   - This ships the `aiGateway` limits, `projectAuditTrigger` and `versionSnapshotGc`, the
     comp-aware webhooks and admin grant, and `ADMIN_EMAILS`.
   - `ADMIN_EMAILS` defaults to the current admin, and can be overridden in
     `functions/.env.<projectId>`.
   - Safe to ship before the client: the triggers only flag, and only delete snapshot docs that
     nothing references.
2. Deploy hosting and rules together: `npm run build && firebase deploy --only hosting,firestore:rules`,
   in **one** command.
   - The new client writes `projectQuota/{uid}` and `projects/{id}/versions/*`, which the old rules
     deny.
   - The new rules require the quota write that old clients don't make.
   - Old cached tabs can still open and save. They can't create projects, and can't open projects
     stored `gz1:` (over 256 KB), until reloaded.
3. Backfill the quota counters: `cd functions && node scripts/backfill-project-quota.mjs` (dry
   run), then again with `--write`. Needs `gcloud auth application-default login` and
   `GOOGLE_CLOUD_PROJECT=flowblockss`.
4. Smoke-test production:
   - Free account: create 3 projects; the 4th opens the upgrade sheet.
   - Save a named version, reload, then restore it.
   - Open one project in two tabs and edit both; the conflict sheet appears.
   - Send 21 AI requests in under a minute; the 21st says "try again in a minute", with no upsell.
   - Admin: comp a paying Pro user to Max; the next renewal keeps Max.
   - Headers: `curl -sI https://flowblockss.web.app/app` shows `cache-control: no-cache` and
     `x-frame-options: SAMEORIGIN`. `/assets/<any>.js` shows `immutable`.
     `/legacy/flowblocks.html` serves the SPA, not the legacy editor.

**Other external blockers:**
- GitHub App Setup URL confirmation (see `GITHUB-SESSION-HANDOFF.md`).
- **GitHub installation ownership proof** (security; see `functions/github/README.md` →
  "Security"):
  1. Enable "Request user authorization (OAuth) during installation".
  2. Add `GITHUB_APP_CLIENT_ID` and `GITHUB_APP_CLIENT_SECRET`.
  3. Then implement the `code` → `/user/installations` check in `githubInstallCallback`.
- Live Razorpay webhook and `aiGateway` secret verification (audit Part 23).
- The first GitHub Actions run of the new CI jobs (needs a push).
- A Firebase web API key restriction to the production domains, in the Google Cloud console.

## Regressions Found

- No regressions introduced by this session's code. One tooling slip was fixed: a cp1252 byte
  written by an edit script. `tests/repo.hygiene.test.mjs` now guards against it.
- Pre-existing bugs found and fixed:
  - racy E2E test
  - `test-clone.mjs` failing on CRLF checkouts
  - version saves not autosaved
  - "keep local" dropping cloud-only versions
  - the harness stylesheet not matching production
  - a Gemini 429 showing an upsell
  - a redundant save on exit
  - `analyze` being O(M·E·N)
  - Pro limit unreachable in the cloud
  - comp grants overwritten by webhooks
  - admin email in the bundle
  - `javascript:` links openable from memory
  - dashboard overflowing at 375 px
  - toolbar title overlap

## Technical Debt Discovered

- Legacy quota counters are client-seeded until the backfill runs.
- `test:rules` (non-isolated) assumes an emulator is already on :8080; prefer
  `test:rules:isolated`.

## Next Candidate Task

Either decide the Max-plan ceiling (a product decision: document it or chunk), or move on to the
GitHub refresh / structural-diff flow. That flow still needs the live GitHub App (see Blocked).

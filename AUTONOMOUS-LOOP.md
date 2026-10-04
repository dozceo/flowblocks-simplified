# FlowBlocks — Autonomous Loop Board

This is the living task board for autonomous engineering sessions. Update it after every task.

Status vocabulary:
- IMPLEMENTED
- TESTED LOCALLY
- EMULATOR VERIFIED
- BUILD VERIFIED
- REQUIRES LIVE VERIFICATION

## Current Goal

1. Keep hardening the native React editor: undo exactness, canvas interactions, resilience.
2. Close remaining dependability / deploy blockers (rules+functions before hosting).

## Pre-push verification + security audit (2026-09-29, this session)

Full suite re-run before pushing, all green: `test:core` 70/70, `test:client` 13/13,
`test:functions` 33/33, `test:rules:isolated` 10/10, `test:integration` 8/8 (see flakiness note
below), `test:billing` 5/5, `test:admin` 4/4, `test:triggers` 4/4, `test:app` 9/9 (see flakiness
note below), `test:e2e` 27/27, `npm run build` clean.

- `test:integration`'s `watchProfile` test failed once when run back-to-back with 4 other
  emulator suites in the same minute (port/JVM contention from a leftover Firestore emulator
  process); passed cleanly in isolation immediately after. Not a code issue.
- `test:app` failed 3 consecutive times at the paste-Mermaid step, root-caused live via CDP
  network tracing to Firestore JS SDK WebChannel reconnection churn against the local emulator's
  long-polling shim under heavy test/process churn (up to 7 reconnecting sessions in 4s, all
  HTTP 200) — not an app bug. Passed cleanly (9/9) once isolated. Documented in
  `tests/e2e/app.emulator.mjs`'s header comment (`9e49751`) so it isn't re-diagnosed. Not a deploy
  gate: `deploy.yml`'s test step only runs `test:core`/`test:client`/`test:functions`, all 100%
  deterministic.

Security audit: `npm audit` clean on production deps (root); 6-9 moderate findings in devDeps
(`firebase-tools`, dev-only) and `functions/` all trace to one upstream `uuid` advisory in
Google's own `gaxios`/`google-gax` internals (needs an explicit-buffer call pattern our code
never uses) — not force-fixed to avoid a breaking `firebase-admin` downgrade right before deploy.
Scanned all tracked files for secret-shaped strings/private key blocks (clean). Removed a
hardcoded live Razorpay key ID from the CI fallback (`6da0638`) — the real secret is already
configured, so it was pure unnecessary exposure. Confirmed: both `dangerouslySetInnerHTML` sites
go through XSS-tested `renderMarkdown`; functions CORS config is correct (`onCall` `cors: true`
is harmless since `request.auth` is still enforced; webhooks are `cors: false`); no admin email
or secret material in the production build output. One gap found and **deferred, not fixed**: no
Content-Security-Policy header yet — risky to add untested immediately before a push (could break
the lazy Three.js CDN load, Razorpay checkout script, or Analytics); added to Medium queue below.

## System Health (last run: 2026-09-29 — this session)

| Check | Command | Result |
|---|---|---|
| Graph core parity + store + undo order + Mermaid invariants + codec | `npm run test:core` | 70/70 pass |
| Production build | `npm run build` | passes |
| Editor shell E2E | `node --test tests/e2e/editor.e2e.test.mjs` | 16/16 pass |
| EditorPage E2E (fake cloud) | `node --test tests/e2e/page.e2e.test.mjs` | 6/6 pass |

## CURRENT STATE / EDITOR STATUS

Native React editor is the product. Migration is complete. No iframe / LegacyFrame work.

**Editor load (Mission 1):** Investigated `Failed to fetch dynamically imported module: …/EditorPage.jsx`.
Not a source regression. Evidence: `npm run build` emits `EditorPage-*.js`; Vite transform of
`/src/pages/EditorPage.jsx` and the full client graph returns 200; `ssrLoadModule` yields the
default export; harness + page E2E render `EditorShell` with blocks. Root cause observed on this
machine: **two Vite processes both listening on port 5175** plus a cold/corrupt `node_modules/.vite`
dep cache, which surfaces in Chrome as a failed dynamic import. Recovery: kill duplicate Vite
listeners, clear `node_modules/.vite`, restart a single `npx vite`. No application code change;
no Mission-1 fix commit (nothing to commit).

**Nested modules (Mission 2):** Already fixed on this branch at `7b7d3b1`
(`src/core/graph/mermaid/reconcile.js`, PRODUCT-PARITY #5, `mermaidInvariants` + parity harness).
Verified this session: AI Gateway → Provider pool parent survives serialize→parse→reconcile.

**Undo order (Mission 3):** Fixed this session — see Completed.

## High Priority Queue

(empty: every P0 and P1 item found so far is done or blocked on an external step)

## Medium Priority Queue

- **P2 — No Content-Security-Policy header.** `firebase.json` has X-Frame-Options, nosniff,
  Referrer-Policy and Permissions-Policy, but no CSP. Needs a careful allowlist (Three.js/Anime.js
  from the CDN used by the lazy 3D chunk, Google Fonts, Firebase, Razorpay's checkout script,
  Analytics) verified against a real 3D load + a real checkout before shipping — do this as its
  own change with `npm run test:e2e`/`test:app` re-run after, not folded into an unrelated commit.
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

Editor recovery and correctness (2026-09-29 Cursor handoff):

1. **EditorPage dynamic import** — investigated; environmental (duplicate Vite on :5175 + stale
   `.vite` cache), not an import-graph / Node-polyfill / codec regression. Build + E2E green after
   single Vite restart. No code commit.
2. **Nested module Mermaid reconcile** — already on branch (`7b7d3b1`); re-verified Provider pool
   keeps `parent` = AI Gateway module id after GraphIR → Mermaid → reconcile.
3. **Undo restores delete order** — legacy `ndel`/`edel` invert appended at array end; Ctrl+Z after
   deleting the first edge left it last. `changeRecord` now stores index; `applyDeltaOps` splices
   back (intentional difference #6). Tests: `tests/core/undoOrder.test.mjs`; parity harness updated.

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

**2026-10-04 — hosting was skipped because the functions step exits 1 after a successful release.**

Run `37146745117` (`11136e5`, push to `main`): tests and the SPA build passed, Firestore rules released, every function was skipped as unchanged, then:

```
Error: Functions successfully deployed but could not set up cleanup policy in location asia-south1.
```

`Deploy to Firebase Hosting` was skipped. `deploy.yml` now sets that 1-day policy with `functions:artifacts:setpolicy` before the deploy, and continues to hosting when that prompt is the only failure. A real functions error (`Functions deploy had errors`) still stops hosting. This is not `firebase deploy --force`, so a function missing from source is still not deleted.

**BLOCKED-EXTERNAL (2026-09-29) — IAM is done; deploy now fails on region mismatch + quota:**

`main` and `migration/react-v1` are pushed to `origin` (up through `321ba96`, plus the uncommitted
`functions/projectIntegrity.js` region fix below). Per this file's own policy (`.claude/CLAUDE.md`
§11 — no production actions, no deploys, from an agent session), every step below needs a human
with Owner access to actually execute; this session only diagnosed and left fixes ready.

All Gen2 IAM bootstrap bindings are now confirmed granted (verified via
`gcloud projects get-iam-policy flowblockss`): `iam.serviceAccounts.ActAs`, Firebase Rules Admin,
`secretmanager.viewer`, and on the compute default SA (`109735553623-compute@developer.gserviceaccount.com`)
`roles/run.invoker`, `roles/eventarc.eventReceiver`, `roles/pubsub.publisher`,
`roles/artifactregistry.reader`, plus `roles/iam.serviceAccountTokenCreator` on both
`firebase-adminsdk-fbsvc` and the Pub/Sub service agent. The `Deploy Firestore Rules and Cloud
Functions` step now gets past IAM entirely and starts actually updating functions.

Two new, unrelated blockers surfaced once IAM stopped being the problem:

1. **Real bug, fixed and pushed (`bfb38f8`): region mismatch.** `projectAuditTrigger` and
   `versionSnapshotGc` (`functions/projectIntegrity.js`) are Firestore-triggered (Gen2), which
   requires the Eventarc trigger to live in the *same region as the Firestore database itself* —
   confirmed via `gcloud firestore databases list --project=flowblockss` to be `asia-south1`, not
   `us-central1`. The file hardcoded `REGION = 'us-central1'` for both, causing a 400 "Invalid
   resource state" on every single deploy attempt regardless of IAM. Fixed by changing that
   constant to `'asia-south1'`; `npm run test:functions` still passes 33/33. **Not committed** —
   review the diff and commit/push when ready.
2. **`Quota exceeded for total allowable CPU per project per region` (Cloud Run, `us-central1`).**
   Seen on run `36575037401` (`main`) after several functions updated successfully
   (`adminSetUserPlan`, `aiGateway`, `githubDisconnect`, `githubInstallCallback`, `razorpayWebhook`);
   7 functions failed this specific way: `adminGetGeminiKeyStatus`, `adminListUsers`,
   `adminTotpEnroll`, `githubListRepositories`, `projectAuditTrigger`, `validateCoupon`,
   `versionSnapshotGc`. This is a genuine GCP quota limit, not a config bug — likely low because
   this is a small/new project. Options for whoever runs the next deploy:
   - Request a Cloud Run CPU quota increase for `us-central1` in the GCP Console (IAM & Admin →
     Quotas → filter "Total allowable CPU per project per region").
   - Or just retry: Gen2 deploys roll functions out with some concurrency, and old + new revisions
     briefly coexist, so a quieter retry (and definitely not two concurrent deploys — see below)
     may fit under the limit.
   - Also worth checking whether any function requests more CPU/memory than it needs
     (`functions/*.js` `onCall`/`onRequest` options), since that directly multiplies into this quota.
3. **Both branches deploying at once caused a collision** — `migration/react-v1`'s run
   (`36575046653`) failed with `429 Quota exceeded ... Per project mutation requests per minute per
   region` and a wall of `409 unable to queue the operation`, racing against `main`'s concurrent run
   against the same Firebase project and functions, compounding blocker 2. Fixed structurally:
   `.github/workflows/deploy.yml`'s trigger is now `branches: [ main ]` only (was
   `[ main, migration/react-v1 ]`) — pushes to `migration/react-v1` no longer auto-deploy at all, so
   this can't recur. `migration/react-v1` still merges into `main` as usual; `main`'s push is what
   ships.

**BLOCKED-EXTERNAL (2026-09-29, current) — one stale function to delete by hand:**

`bfb38f8` is live on `main`. Run `36580118935` got further than ever: Firestore rules deployed
(`✔ released rules firestore.rules`), the CPU-quota errors from blocker 2 above didn't recur, and
the functions source uploaded fine. It failed on a new, unrelated, and much smaller issue:
`versionSnapshotGc` used to be deployed at `us-central1` (from before this session's region fix).
Now that local source declares it at `asia-south1`, Firebase CLI sees the old `us-central1` copy as
orphaned and — correctly, since the deploy step never passes `--force` — refuses to delete it
non-interactively rather than silently dropping a live function:

```
Error: The following functions are found in your project but do not exist in your local source code:
	versionSnapshotGc(us-central1)
Aborting because deletion cannot proceed in non-interactive mode. To fix, manually delete the functions by running:
	firebase functions:delete versionSnapshotGc --region us-central1
```

Confirmed via `gcloud functions list` (read-only) that `projectAuditTrigger` has no such stale
`us-central1` twin — it never successfully deployed before this session, so only `versionSnapshotGc`
needed the one-time cleanup. Done — deleted, and confirmed gone via `gcloud functions list`.

**BLOCKED-EXTERNAL (2026-09-29, current) — region fix confirmed working; two smaller items left:**

The stale-function delete unblocked the big one. Run `36604510495` (manually triggered via
`workflow_dispatch` on `main`, commit `4e655d4`) is the best result yet:
`projectAuditTrigger(asia-south1)` and `versionSnapshotGc(asia-south1)` both show
**"Successful create operation"** — the region fix (`bfb38f8`) is fully working. 19 of 22 functions
deployed successfully. It still failed overall (exit code 1) on two separate, smaller things:

1. **Cloud Run CPU quota, still occasionally hit** (blocker 2, upthread) — only 3 functions this
   time: `adminLock(us-central1)`, `adminSetUserPlan(us-central1)`, `githubInstallCallback(us-central1)`.
   The failing set has shrunk every attempt (7 → 3), which points to transient rollout contention
   rather than a hard cap — worth just retrying solo (one branch, no concurrent runs) before
   requesting a quota increase.
2. **New: no Artifact Registry cleanup policy for `asia-south1`** — the region fix means functions
   now deploy there for the first time, and Firebase CLI won't proceed non-interactively without
   one:
   ```
   Error: Functions successfully deployed but could not set up cleanup policy in location asia-south1.
   Pass the --force option to automatically set up a cleanup policy or run
   'firebase functions:artifacts:setpolicy' to manually set up a cleanup policy.
   ```
   This is a one-time setup, same shape as the earlier Gen2 IAM bootstrap bindings. Since deploy.yml
   deliberately never passes `--force`, run this by hand once:
   ```
   firebase functions:artifacts:setpolicy
   ```
   (interactive; answer for the `asia-south1` repository. If it needs to run non-interactively,
   `gcloud artifacts repositories set-cleanup-policies` against the `gcf-artifacts` repo in
   `asia-south1` is the underlying primitive.)

Both are one-time/production items for a human to run (`.claude/CLAUDE.md` §11). After running the
cleanup-policy setup, rerun `Deploy to Firebase` on `main` once (not `workflow_dispatch` from an
agent session — a push, or `gh workflow run`/rerun from your own terminal) and inspect the log the
same way as before. If the quota errors don't recur, this should finally reach and complete the
Hosting step.

**Original hosting-only-account note (superseded by the above, kept for history):**

`.github/workflows/deploy.yml` deploys rules and functions **first**, and hosting only if that
succeeds (no `--force`, so it never deletes a function) — this fail-safe has held through every
failed run above; production hosting has not been touched by any of them. The original
`FIREBASE_SERVICE_ACCOUNT_FLOWBLOCKSS` (from `firebase init hosting:github`) lacked the roles below;
a new dedicated account now carries them:
  - Firebase Rules Admin
  - Cloud Functions Admin
  - Service Account User
  - Secret Manager Secret Accessor (superseded — see `secretmanager.viewer` note above)
  - Artifact Registry Writer
  - Cloud Build Editor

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

## Next Exact Task

Fix Mermaid round-trip duplicate node ids found by the parked fuzz harness
(`tests/core/fuzz.test.mjs.wip`): after some edit sequences, `serialize → importMermaid/reconcile`
produces `duplicate node id` validation errors. Promote that fuzz to a tracked `*.test.mjs` once
green, or pick the next user-visible canvas defect (port targeting, zoom-toward-cursor, reconnect)
with a regression test.

## Next Candidate Task (external / product)

Either decide the Max-plan ceiling (a product decision: document it or chunk), or move on to the
GitHub refresh / structural-diff flow. That flow still needs the live GitHub App (see Blocked).

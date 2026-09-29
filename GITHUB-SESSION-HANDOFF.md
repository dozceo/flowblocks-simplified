# GitHub Integration — Session Handoff

Working notes for whoever (human or agent) picks this up next. Covers everything built, deployed,
and learned about the GitHub App integration in this session. Read `GITHUB-INTEGRATION.md` for the
user-facing feature description and `functions/github/README.md` for setup steps — this doc is the
"what actually happened, what's still broken, what to check first" layer on top of those.

## Current status (as of this session's end)

**Not yet confirmed working end-to-end.** The user was walking through the GitHub App install flow
and hit two GitHub-side configuration issues (both diagnosed and fix instructions given, but not
yet confirmed fixed):

1. **Callback URL** was pointed at a placeholder (`.../githubWebhook`, a function that doesn't
   exist yet) instead of `.../githubInstallCallback`. User said they fixed this.
2. **Setup URL was never set at all** (a *different* field from Callback URL, under the App's
   "Post installation" section). Without it, GitHub finishes installing and dumps the user on
   `github.com/settings/installations/{id}` instead of redirecting back into FlowBlocks — this is
   what "the page is stuck here" was. Fix given, not yet confirmed applied.

**Next step when resuming**: ask whether the Setup URL fix was applied, and if so, walk through
Clone repo → Connect GitHub → pick a repo → pick a branch → Analyze end-to-end. If it still
doesn't redirect correctly, check `githubInstallCallback`'s logs specifically — as of this
session's last check it had **zero invocations ever**, confirming GitHub had never once called it.

## What GitHub App fields must be set (github.com/settings/apps/flowblocks)

| Field | Value | Section |
|---|---|---|
| Callback URL | `https://us-central1-flowblockss.cloudfunctions.net/githubInstallCallback` | Identifying and authorizing users |
| Setup URL | `https://us-central1-flowblockss.cloudfunctions.net/githubInstallCallback` (**same URL as Callback URL**) | Post installation |
| Redirect on update | checked (optional but recommended) | Post installation |
| Webhook → Active | unchecked (Milestone B, not built) | Webhook |
| Webhook URL | `https://us-central1-flowblockss.cloudfunctions.net/githubWebhook` (placeholder, function doesn't exist yet, harmless as long as Active is off) | Webhook |
| Repository permissions | Metadata: Read-only, Contents: Read-only, nothing else | Permissions |
| "Request user authorization (OAuth) during installation" | doesn't matter either way — `githubInstallCallback` doesn't use the `code` param this adds | Identifying and authorizing users |

**Why both Callback URL and Setup URL matter**: Callback URL fires (with `?code=...` appended)
only when the OAuth-during-install checkbox is on. Setup URL fires unconditionally after any
install/update, with `?installation_id=...&setup_action=install|update&state=...` — no `code`.
Our `githubInstallCallback` function only reads `installation_id`, `setup_action`, and `state`
(never `code`), so pointing **both** fields at it is the robust fix regardless of that checkbox.

## GitHub App identity

- **App name / slug**: `flowblocks` (slug used to build the install URL: `github.com/apps/flowblocks/installations/new`)
- **App ID**: `5095903`
- **Owner**: `@dozceo`
- Private key: **was pasted directly into this chat session by the user** — treat the original key
  as compromised (it's in conversation history/logs now, even though it never left this session's
  own tool calls otherwise). **Recommend rotating it** next time someone's in the GitHub App
  settings: generate a new key, `firebase functions:secrets:set GITHUB_APP_PRIVATE_KEY` with the
  new one (paste only into that terminal prompt, never into chat), delete the old key from GitHub.
  Not urgent — the App only has read-only Metadata/Contents access — but should happen.

## Firebase project & secrets state

Project: `flowblockss` (note: **two** Hosting sites exist under this project —
`flowblockss.web.app` is the one actually in use / the one the user visits; `flowblocks.web.app`
is a second site tied to a Firebase Web App resource that turned out to be a red herring this
session (last released 2026-09-26, unrelated to this work — don't deploy there by mistake, and
don't assume it's "the real one" just because its name matches the App's slug).

Secrets set in Secret Manager (`firebase functions:secrets:get NAME` to check existence without
revealing values):
- `GITHUB_APP_ID` = `5095903` (real value, set directly by the assistant from what the user pasted)
- `GITHUB_APP_PRIVATE_KEY` = real value (see rotation note above)
- `GITHUB_APP_WEBHOOK_SECRET` = a freshly `openssl rand -hex 32` generated value — not a
  placeholder, but also not yet used by any deployed function (Milestone B webhook doesn't exist)
- `GEMINI_API_KEY` = pre-existing, reused as-is for the new AI-assisted analyzer (no new secret
  needed there)

Non-secret params in `functions/.env.flowblockss` (committed, safe — no secrets in this file):
```
GITHUB_APP_SLUG=flowblocks
APP_BASE_URL=https://flowblockss.web.app
```
If you ever see a deploy fail with "have no value for the following environment variables:
GITHUB_APP_SLUG, APP_BASE_URL" — this file is missing or wasn't picked up; recreate it.

All 6 GitHub Cloud Functions are deployed and live as of commit `06a1587`:
`githubCreateInstallState`, `githubInstallCallback`, `githubDisconnect`, `githubListRepositories`,
`githubListBranches`, `githubAnalyzeRepository`. Firestore rules for the 3 new collections
(`githubInstallations`, `githubOAuthState`, `githubAnalysisUsage`) are released.

## Known infra quirk: Cloud Run CPU quota

During the very first full deploy, 3 *unrelated* pre-existing functions (`adminSetGeminiKey`,
`adminTotpReset`, `adminTotpVerify`) failed to redeploy with "Quota exceeded for total allowable
CPU per project per region" in us-central1 — both in a full batch deploy and retried solo. Their
previous revisions kept serving (Cloud Run always keeps the last healthy revision on a failed
rollout), so there was no outage, and no code in those functions changed anyway. If you deploy a
large batch of functions again and see this, it's a project-level GCP quota ceiling, not a bug —
either request a quota increase in GCP Console (IAM & Admin → Quotas) or just retry later.

## Architecture: what was actually built

**Not a git client.** No commits, PRs, code edits, or writes of any kind ever land in the
connected repository. Read-only Metadata + Contents permissions only.

### Backend (`functions/github/`)
- `app.js` — GitHub App JWT/installation-token minting via `@octokit/auth-app` + `@octokit/rest`.
  Exports `GITHUB_APP_SECRETS` (the two `defineSecret`s every GitHub-facing function must declare
  in its `secrets:[]` config).
- `installations.js` — `githubCreateInstallState` (onCall, mints a CSRF nonce +
  `githubOAuthState/{state}` doc), `githubInstallCallback` (**onRequest**, not onCall — GitHub
  does a plain browser redirect with no Firebase auth context), `githubDisconnect`, and the shared
  `getOwnedInstallation(uid, installationId)` ownership guard every other GitHub function calls
  first.
- `repositories.js` — `githubListRepositories`, `githubListBranches`.
- `tree.js` — `fetchRepoTree` (branch → commit SHA → recursive git tree, paths+sizes only, never
  blob content by default) and `fetchFileContent` (fetches one file, returns `null` — never
  throws — on anything binary/oversized/unreadable). `PRIORITY_FILES` regex list (package.json,
  framework configs, README, etc.) is exported from here.
- `analyzer.js` — the **deterministic fallback** analyzer (directory-name heuristic table,
  package.json dependency matching, regex import-graph sampling, monorepo `workspaces` detection,
  a 500-file work-budget cap that sets `analysisTruncated` rather than failing). Exports
  `groupCandidateDirectories` and `pickSampleFiles` which `import.js` also reuses for file
  selection regardless of which analyzer ends up running. 11 unit tests, all pure/no-network.
- **`aiAnalyzer.js` — the PRIMARY analyzer now** (added after the user explicitly asked to switch
  from "just heuristics" to "run AI through it"). Sends the file tree + a broad, budget-capped
  set of file excerpts to Gemini (reuses `GEMINI_API_KEY`, same secret as `functions/ai.js`'s
  `aiGateway`) with a system prompt demanding a specific JSON shape
  (`candidateModules`/`dependencies` matching the exact RepoIR contract). `sanitizeResult()`
  validates every field against the real file tree before trusting it — unknown categories,
  fabricated paths, self-edges, and dangling edge references are all dropped, never passed
  through. 7 unit tests including a mocked-fetch integration test.
- `graphir.js` — pure `repoIRToGraphIR()`, converts either analyzer's RepoIR output into the exact
  FlowBlocks node/edge schema. Deterministic grid layout by category column. Never re-run
  client-side — the import preview UI only filters/renames the already-returned arrays.
- `metering.js` — per-user monthly analysis counter (`githubAnalysisUsage/{uid}`), same
  atomic-transaction pattern as `functions/metering.js`'s AI request metering. Limits: Free 5,
  Pro 30, Max unlimited (`functions/plans.js`, `githubAnalysisLimitFor`). Available on **every**
  plan — it's metered, not paywalled, since it's read-only/structural.
- `import.js` — `githubAnalyzeRepository`, the orchestrator: ownership check → reserve metering
  slot → fetch tree → build a file selection spanning **every** non-noise directory (up to 300
  fetches / 700KB total content, both caps configurable at the top of the file) → try
  `analyzeRepositoryWithAI`, catch any error and fall back to `analyzeRepository` → convert via
  `graphir.js` → return `{repoIR, graphIR, defaultInclude, meta}`. `meta.aiAssisted` tells the
  caller which path actually ran. `timeoutSeconds: 300` (bumped from 180 to give the AI call
  headroom).

### Client (`src/services/githubService.js`, `src/features/github/*.jsx`)
Built by the assistant directly (a background agent assigned to this failed on a session rate
limit before writing anything). Wired into `src/pages/DashboardPage.jsx` as three entry points:
**Import JSON** (relabeled from "Open file…", same handler), **Clone repo** (opens
`GitHubConnectCard`, a wizard: connect → pick repo → pick branch → import preview), **Paste
Mermaid** (a copy-a-prompt-into-your-own-coding-AI card, user's verbatim prompt text).

**Note**: as of this handoff, `GitHubConnectCard.jsx`, `RepoPicker.jsx`, `BranchPicker.jsx`,
`ImportPreview.jsx`, `PasteMermaidCard.jsx`, `DashboardPage.jsx`, `EditorPage.jsx`,
`LegacyFrame.jsx` have all been **further edited by a different, concurrent session** on top of
what's described in the git history below — adding a `LoadingRow`/`Spinner` component and a
cinematic launch-screen transition system. Those edits are already committed (`b6964d0`). This
handoff's file-by-file description reflects the *original* implementation's intent/contract, not
necessarily every current line — re-read the files if behavior seems different than described.

### Legacy editor (`public/legacy/flowblocks.html`)
Two additive patches, both already committed and syntax-checked:
1. `Inspector.nodeView` — renders a "Repository source" section (list of "Open on GitHub" links)
   when a node has a `repoSources` array.
2. `Inspector.projectView` — renders owner/repo/branch/last-analyzed when `graph.metadata.github`
   is set.
3. The `Bridge`'s `load` message handler — if the postMessage payload includes a non-empty
   `importMermaid` string, runs `FB.parseMermaid` + `IO.loadParsed` automatically once (guarded by
   `Bridge._importedMermaid` so it never re-fires). This is what the "Paste Mermaid" Dashboard
   entry point relies on: it writes the pasted text to
   `sessionStorage['flowblocks.importMermaid.{projectId}']`, and `EditorPage.jsx` reads+clears
   that key once on mount, passing it down through `LegacyFrame` as the `importMermaid` prop.

### Firestore (`firestore.rules`)
Three new collections, all server-write-only (Cloud Functions via Admin SDK bypasses rules
entirely; clients can only ever `get`/`list` their own docs, never write):
```
match /githubInstallations/{installationId} {
  allow get: if signedIn() && resource.data.uid == request.auth.uid;
  allow list: if signedIn() && resource.data.uid == request.auth.uid;
  allow write: if false;
}
match /githubOAuthState/{state} { allow read, write: if false; }
match /githubAnalysisUsage/{uid} {
  allow get: if isSelf(uid);
  allow list, write: if false;
}
```
Doc id for `githubInstallations` is GitHub's numeric installation id (not the uid) — ownership is
checked on `resource.data.uid`, same pattern as the existing `invoices` collection.

## Explicitly NOT built (Milestone B — documented roadmap only)

- Refresh/re-analyze with a structural diff against a previously-imported project (must never
  silently overwrite user notes/decisions/renames)
- `githubWebhook` function (push/repository/installation/installation_repositories events,
  HMAC-verified via `req.rawBody` — `GITHUB_APP_WEBHOOK_SECRET` is already set and waiting for
  this to exist)
- Deleted/renamed/transferred-repo detection (inherently a refresh-time concern)
- Any commit/PR/code-editing capability — explicitly out of scope for this whole feature, not just
  "not yet built"

## Test status

All green as of `06a1587`:
- `npm run test:functions` — 18 tests (11 deterministic analyzer/GraphIR + 7 AI analyzer,
  including a mocked-Gemini-response integration test)
- `npm run test:rules` — includes 3 new blocks for the GitHub Firestore collections
- `npm run test:client` — 2 regression tests confirming `repoSources`/`metadata.github` are purely
  additive and don't break pre-existing (non-GitHub) project records
- `npm run build` — passes

Note: `package.json` now also has `test:core` and `test:e2e` scripts (added by the concurrent
session mentioned above, unrelated to GitHub work) — `npm test` runs rules → functions → client →
core in sequence.

## Files touched (for a diff/review starting point)

```
git log --oneline b1c92e9^..06a1587
```
covers exactly the two GitHub-integration commits: `b1c92e9` (Milestone A: full backend + client +
legacy editor patches + docs) and `06a1587` (AI-assisted analyzer swap). Everything under
`functions/github/`, `src/features/github/`, `src/services/githubService.js` is net-new from this
work; `firestore.rules`, `functions/index.js`, `functions/plans.js`, `functions/README.md`,
`package.json`, `tests/firestore.rules.test.mjs` have targeted additions; `public/legacy/
flowblocks.html`, `src/components/LegacyFrame.jsx`, `src/pages/DashboardPage.jsx`, `src/pages/
EditorPage.jsx` have the small additive patches described above (though see the note about further
concurrent edits on top).

## Uncommitted, not-mine, don't touch

At session end, `src/pages/PaymentPage.jsx` had an uncommitted Razorpay UPI-dismiss fix from
another session — left alone deliberately, not part of this work. There's also active, substantial
uncommitted work from (presumably) another concurrent session under `src/core/`, `src/workers/`,
`src/features/editor/`, `tests/e2e/`, `docs/`, `scripts/` as of this handoff — this repo has
multiple sessions working on it in parallel; check `git status` before assuming a clean tree.

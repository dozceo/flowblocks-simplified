# GitHub App setup

This integration reads a connected repository's structure and proposes a FlowBlocks system map.
It is not a git client: no commits, no pushes, no pull requests, no code editing ever happens
against the repository. Only two read-only permissions are requested.

## 1. Register the GitHub App

On github.com → Settings → Developer settings → GitHub Apps → New GitHub App:

- **GitHub App name**: anything recognizable (e.g. `FlowBlocks`). This becomes the App's public
  slug, used to build the install URL.
- **Homepage URL**: your deployed Hosting URL (e.g. `https://flowblocks-beta.web.app`).
- **Callback URL**: the deployed `githubInstallCallback` Cloud Function's URL — after
  `firebase deploy --only functions`, this is printed as something like
  `https://us-central1-<project>.cloudfunctions.net/githubInstallCallback`. There is no Hosting
  rewrite for this — it's called directly, exactly like `razorpayWebhook` already is.
- **Webhook**: leave **Active** unchecked for now. Webhook handling is a documented follow-up
  (Milestone B), not part of this feature yet — but generating a webhook secret now is harmless
  and saves a step later.
- **Repository permissions**:
  - **Metadata**: Read-only
  - **Contents**: Read-only
  - Nothing else. No write permissions, no organization permissions, no account permissions.
- **Where can this GitHub App be installed?**: Any account (or "Only on this account" if you want
  to restrict testing to your own repos first).

Save the App. Note its **App ID**. Generate and download a **private key** (.pem).

## 2. Set secrets and parameters — never paste the private key into chat or a commit

Run these yourself from a terminal with the Firebase CLI authenticated against this project:

```
firebase functions:secrets:set GITHUB_APP_ID
firebase functions:secrets:set GITHUB_APP_PRIVATE_KEY
firebase functions:secrets:set GITHUB_APP_WEBHOOK_SECRET
```

For `GITHUB_APP_PRIVATE_KEY`, paste the full contents of the downloaded `.pem` file (including the
`-----BEGIN/END-----` lines) when prompted — the CLI reads secret values from stdin/prompt, not
from your shell history.

Two more values are **not secret** (safe to appear in a URL/redirect) and are set as Cloud
Functions v2 params rather than secrets, either via a `functions/.env` file (for local emulation)
or `firebase functions:config` / `--set-params` at deploy time:

```
GITHUB_APP_SLUG=<the-app-slug-from-its-settings-page-url>
APP_BASE_URL=https://your-deployed-hosting-url
```

`GITHUB_APP_SLUG` builds the public `https://github.com/apps/<slug>/installations/new` URL.
`APP_BASE_URL` is where `githubInstallCallback` redirects back to after GitHub's own redirect
(`/app?github=connected|cancelled|pending|error`).

## 3. Install the App and test

1. Deploy: `firebase deploy --only functions,firestore:rules`.
2. From the FlowBlocks Dashboard, click **Clone repo** → **Connect GitHub**. This calls
   `githubCreateInstallState`, then redirects the browser to GitHub's install page.
3. Install the App on at least one public repo and one private repo you own, to exercise both
   the public-repo path and the private-repo-permission-granted path. Also try a small monorepo
   (2+ `package.json` files) to see the grouping behavior, and — if you want to see the "Large
   repository detected" banner for real — a large public OSS repo (5,000+ files).
4. GitHub redirects back to `/app?github=connected`. The Dashboard should show the connected
   account. Pick a repository, pick a branch, and run an analysis.

## Security: who can link an installation

`githubInstallCallback` receives `installation_id` as a plain query parameter, and the App's
credentials can read any installation of the App. The CSRF `state` only proves which FlowBlocks
user started the flow. So the callback checks two things (`installClaim.js`, unit-tested):

1. It never reassigns an installation that is already linked to a different FlowBlocks account.
2. For a new link, GitHub must report the installation as created or updated after the state was
   minted, meaning the user just installed or re-saved it.

**Still to do (needs GitHub App settings + a new secret):**
1. Enable *Request user authorization (OAuth) during installation* in the GitHub App settings.
2. Add `GITHUB_APP_CLIENT_ID` and `GITHUB_APP_CLIENT_SECRET`.
3. In the callback, exchange the `code` GitHub appends for a user token, and require the
   `installation_id` to appear in `GET /user/installations`.

That is GitHub's own proof that the person in the browser can access the installation. It makes
the time-window check unnecessary.

## What each endpoint does

- `githubCreateInstallState` (`onCall`): mints a one-time CSRF nonce (`githubOAuthState/{state}`,
  10-minute TTL) and returns the GitHub install URL to redirect to.
- `githubInstallCallback` (`onRequest`): GitHub's own browser redirect after install/cancel. Not a
  callable — GitHub performs a plain GET with no Firebase Auth context, so this must be a raw HTTP
  function (same reasoning as `razorpayWebhook`). Validates the state nonce, looks up the
  installation's account via the App-level Octokit client, and writes/updates
  `githubInstallations/{installationId}`. Always ends in a 302 redirect back into the SPA —
  never a blank page or a raw error, even on failure.
- `githubDisconnect` (`onCall`): marks FlowBlocks' own installation record `disconnected`. Does
  **not** uninstall the App on GitHub's side — that stays the user's own action from GitHub's
  settings, consistent with this feature never acting on the repository unprompted.
- `githubListRepositories` / `githubListBranches` (`onCall`): list repos/branches accessible to an
  installation the caller owns.
- `githubAnalyzeRepository` (`onCall`, metered): fetches a structural snapshot (file tree + a
  broad, capped set of file contents sampled across every directory — never a full clone), then
  tries `aiAnalyzer.js` (reuses the `GEMINI_API_KEY` secret already used by `aiGateway`) to
  propose the architecture; on any AI failure it automatically falls back to the deterministic
  `analyzer.js` heuristics instead. Either path converts to a GraphIR fragment via `graphir.js`
  and returns it plus a `defaultInclude` map for the import-preview screen. The response's
  `meta.aiAssisted` flag says which path actually ran.

## Data model

- `githubInstallations/{installationId}`: `{uid, ownerType, ownerLogin, status, createdAt, updatedAt}`.
  Written only by `githubInstallCallback`/`githubDisconnect` via the Admin SDK. Client can `get`/
  `list` (filtered `where('uid','==',uid)`) its own installations, never write.
- `githubOAuthState/{state}`: `{uid, createdAt, expiresAt}`. Fully closed to every client — minted
  and consumed only by Cloud Functions.
- `githubAnalysisUsage/{uid}`: current-period repository-analysis counter, mirrors `aiUsage/{uid}`.
  Written only by `githubAnalyzeRepository`'s atomic reserve/release transaction. Client read-only.

## Limits

Repository analysis is available on every plan (it's read-only/structural, not a paid capability)
but metered per calendar month: Free 5, Pro 30, Max unlimited (`functions/plans.js`,
`githubAnalysisLimitFor`). `githubListRepositories`/`githubListBranches` are unmetered.

## Not built yet (see the repo's `GITHUB-INTEGRATION.md` for the full roadmap)

Refresh/re-analyze with a structural diff, the webhook handler (`push`/`repository`/
`installation`/`installation_repositories`), deeper AI-assisted confidence scoring, and detection
of a deleted/renamed/transferred repository are explicit, documented follow-up work — not
implemented here.

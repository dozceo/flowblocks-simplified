# Cloud Functions Architecture

Firebase Cloud Functions v2 configured in region `us-central1`.

## Endpoints

1. **`serviceHealth`** (`onCall`): Authenticated smoke test verifying Firebase Admin and Auth context.
2. **`aiGateway`** (`onCall`): Server-authoritative Gemini proxy. Reserves one AI allowance slot
   (`functions/metering.js`) before calling Gemini with the `GEMINI_API_KEY` secret, and releases
   the slot if Gemini rejects or fails the request. The browser never holds a model API key.
3. **`getUsage`** (`onCall`): Returns the caller's current-period AI usage (`plan`, `limit`, `count`, `remaining`).
4. **`startSubscription`** (`onCall`): Creates (or idempotently reuses) a Razorpay Subscription for
   `pro`/`max`, optionally with a seven-day trial `start_at`. See `functions/billing.js`.
5. **`cancelSubscription`** (`onCall`): Cancels the caller's subscription — immediately if nothing
   has been charged yet (prevents the day-8 trial charge), otherwise at the end of the paid cycle.
6. **`razorpayWebhook`** (`onRequest`): Verifies `X-Razorpay-Signature` against the *raw* request
   body, de-dupes by `X-Razorpay-Event-Id` (falling back to a body hash), guards against
   out-of-order delivery per subscription, and handles `subscription.authenticated/activated/
   charged/cancelled/halted`, `payment.failed`, and `invoice.paid`. See `functions/webhooks.js`.
7. **`validateCoupon`** (`onCall`): Promotional code verification and redemption service (stub, beta).
8. **`adminTotp*` / `adminLock`**: Admin console TOTP second factor (`functions/admin.js`), unrelated to billing.
9. **`githubCreateInstallState`** (`onCall`) / **`githubInstallCallback`** (`onRequest`) /
   **`githubDisconnect`** (`onCall`): GitHub App connect/install/disconnect flow.
10. **`githubListRepositories`** / **`githubListBranches`** (`onCall`): list repos/branches
    accessible to a connected installation the caller owns.
11. **`githubAnalyzeRepository`** (`onCall`, metered): fetches a structural repository snapshot,
    runs a deterministic (non-AI) architecture heuristic, and returns a proposed FlowBlocks
    GraphIR fragment for the import-preview screen. See `functions/github/README.md` for the full
    GitHub App setup, endpoint, and data-model documentation, and the repo root
    `GITHUB-INTEGRATION.md` for what this feature does and does not do.

## Data model

- `users/{uid}`: `plan` (`free|pro|max`), `planStatus` (`none|trialing|active|halted|cancelled`),
  `subscriptionId`, `trialUsed`, `trialStartedAt`/`trialEndsAt`, `razorpayCustomerId`. Written only
  by Cloud Functions via the Admin SDK — Firestore rules block every client write to these fields.
- `subscriptions/{uid}`: mirrors the Razorpay Subscription (status, current cycle bounds, charge
  amount/date, cancellation state). Client read-only.
- `aiUsage/{uid}`: current-period AI request counter, written only by `metering.js`'s atomic
  reserve/release transaction. Client read-only.
- `invoices/{razorpayInvoiceId}`: mirrors the Razorpay Invoice entity from `invoice.paid` webhooks
  (amount, PDF `short_url`, tax fields if the merchant's Razorpay account has GST configured).
  Client read-only, queried by `uid`.
- `webhookEvents/{eventId}`, `billingConfig/{doc}`: server-only, no client access at all.
- `projects/{projectId}`: gained `nodeCount`, `nodeEdgeCount`, `versionCount` integer fields
  (computed client-side at save time) so Firestore rules can enforce the Free/Pro block and
  named-version limits without parsing the opaque `serializedState` JSON blob.
- `githubInstallations/{installationId}`, `githubOAuthState/{state}`, `githubAnalysisUsage/{uid}`:
  see `functions/github/README.md`.

## Razorpay setup (test mode)

```
firebase functions:secrets:set RAZORPAY_KEY_ID
firebase functions:secrets:set RAZORPAY_KEY_SECRET
firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET
firebase functions:secrets:set GEMINI_API_KEY
```

## GitHub App setup

See `functions/github/README.md` for the full GitHub App registration steps, required secrets
(`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_WEBHOOK_SECRET`) and params
(`GITHUB_APP_SLUG`, `APP_BASE_URL`).

Razorpay Plans are created lazily on first `startSubscription` call and cached in
`billingConfig/razorpayPlans` — never create them by hand in the dashboard, or the cache and the
dashboard will disagree on price.

GST: this codebase never computes tax figures itself. Configure the real GSTIN and business
address in the Razorpay Dashboard (Settings → GST Details) — Razorpay then stamps CGST/SGST/IGST
onto invoices automatically. Until that's done (and confirmed by the account owner's CA), invoices
are recorded with `gstStatus: 'pending_gst_configuration'`.

## Security Directives
- **Zero Client Trust**: All functions verify Firebase ID tokens (`onCall`) or webhook signatures
  against the raw body (`onRequest`) server-side.
- **Authoritative Membership**: Derive workspace membership strictly from
  `workspaces/{workspaceId}/members/{uid}` records in Firestore. Never trust a browser-supplied
  workspace ID, plan, or price.
- **Secret Custody**: Razorpay and Gemini secrets live strictly in Firebase Secret Manager, never
  bundled in the frontend client or forwarded to the legacy editor iframe.
- **Idempotency everywhere it matters**: subscription creation, webhook processing, and invoice
  recording are all safe to retry or redeliver without duplicating state, charges, or emails.

# Razorpay test-mode verification runbook

This wasn't run yet — no Razorpay test-mode credentials were available in this environment, and
there's no browser-automation tool here to click through the actual Checkout popup (a human has
to authorize a test card/UPI mandate at least once). Everything below is independent of code
changes; run it before trusting this in front of a real customer.

## 0. One-time setup

```
cd functions
cp .env.example .env        # for local emulator runs
# fill RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET / RAZORPAY_WEBHOOK_SECRET / GEMINI_API_KEY
# with keys from a Razorpay account in TEST MODE (dashboard toggle top-right)
```

For a deployed check (needed for the webhook, since Razorpay can't reach `localhost`):
```
firebase functions:secrets:set RAZORPAY_KEY_ID
firebase functions:secrets:set RAZORPAY_KEY_SECRET
firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET
firebase functions:secrets:set GEMINI_API_KEY
firebase deploy --only functions,firestore:rules,firestore:indexes
```
In the Razorpay dashboard (test mode): Settings → Webhooks → add
`https://<region>-<project>.cloudfunctions.net/razorpayWebhook`, subscribe to
`subscription.authenticated`, `subscription.activated`, `subscription.charged`,
`subscription.cancelled`, `subscription.halted`, `payment.failed`, `invoice.paid`, and copy the
webhook secret it gives you into `RAZORPAY_WEBHOOK_SECRET`.

## 1. Trial signup and day-8 charge scheduling

1. Sign in, go to `/plans`, choose "Try Pro for 7 days".
2. On the Trial confirmation page, note the exact date/time shown — this must equal `now + 7
   days` in your local time zone.
3. Confirm. On the Payment page, authorize with a Razorpay test card (`4111 1111 1111 1111`, any
   future expiry/CVV) or a test UPI handle from Razorpay's test-mode docs.
4. In the Razorpay dashboard, open the created Subscription and check `start_at` — it must match
   what step 2 displayed, converted to the same UTC instant.
5. Confirm the Processing page moves to the Success page within a few seconds (this means the
   `subscription.authenticated` webhook landed and was signature-verified).
6. **Pass condition**: `subscriptions/{uid}` in Firestore shows `status: 'authenticated'`,
   `trial: true`, `chargeAt` seven days out; `users/{uid}` shows `plan: 'pro'`,
   `planStatus: 'trialing'`.

## 2. No charge during days 1–7

- In the Razorpay dashboard, check the subscription's invoice list — there must be **no**
  collected/captured payment yet, only the mandate authorization (₹0 or a token auth, depending
  on the payment method — verify what your enabled methods actually do in test mode and make sure
  the Billing page's "₹0 today" copy matches that reality for each method you support).

## 3. Cancel before day 8 prevents the charge

1. Start a fresh trial (a different test account, since one trial per account).
2. Go to Billing → Cancel subscription → confirm.
3. **Pass condition**: Razorpay shows the subscription as `cancelled` immediately; no invoice is
   ever generated for it; `users/{uid}.planStatus` becomes `cancelled`/plan `free` right away
   (the app does this optimistically, not waiting on the webhook — confirm the webhook later
   arrives and doesn't undo it).

## 4. No duplicate subscriptions on double-click / refresh

1. On the Payment page, open dev tools, throttle network, and click "Authorize with Razorpay"
   twice quickly, and separately try a hard refresh mid-flow before authorizing.
2. **Pass condition**: only one Subscription object exists in the Razorpay dashboard for that
   account/tier; `startSubscription`'s idempotency path (functions/billing.js) returned
   `reused: true` on the second call — check Cloud Functions logs.

## 5. Webhook signature verification and idempotency

1. In the Razorpay dashboard, use "Resend webhook" on any delivered event.
2. **Pass condition**: Cloud Functions logs show `duplicate: true` in the response and no
   Firestore state changes the second time. Also try POSTing a payload with a tampered
   `X-Razorpay-Signature` header (e.g. via `curl`) and confirm it's rejected with 400.
3. Out-of-order check: if you can capture two real webhook payloads for the same subscription,
   replay the older one *after* the newer one has already been processed, and confirm the
   subscription doc is unchanged (guarded by `lastEventCreatedAt` in functions/webhooks.js).

## 6. Invoices — exactly one per charge, GST-aware

1. Let a trial reach day 8 (or subscribe directly, no trial) so a real charge happens.
2. **Before this counts as verified**: go to Razorpay Dashboard → Settings → GST Details and
   enter the real GSTIN/business address — **do this only after your CA has confirmed it**, since
   this codebase deliberately never computes tax figures itself (see functions/invoices.js).
3. Confirm exactly one `invoice.paid` webhook fires per charge, exactly one document appears in
   Firestore `invoices/`, and it shows on the Billing page with a working PDF download link. If
   GST wasn't configured yet, `gstStatus` will read `pending_gst_configuration` — that's the
   intended fallback, not a bug.
4. Confirm only one receipt email arrives (Razorpay's own, from `customer_notify: 1` — this
   codebase never sends a second one).

## 7. Halted / failed payment handling

1. Razorpay's test mode has specific test values that simulate a failed/declined charge — use
   their current documented test card/UPI failure values (check the Razorpay docs' test data
   page, since these values can change).
2. **Pass condition**: `payment.failed` webhook updates `subscriptions/{uid}.lastPaymentFailure`
   without downgrading the plan (Razorpay hasn't given up yet). After Razorpay exhausts retries
   and fires `subscription.halted`, confirm `users/{uid}` moves to `plan: 'free'`,
   `planStatus: 'halted'`, and that the account's projects/versions are all still intact and
   readable.

## 8. Error and status pages

Manually trigger each `/billing/error/:kind` route (or force the underlying condition — e.g.
close the Checkout popup for `checkout-cancelled`, throttle network for `network-outage`) and
confirm the copy in `src/pages/BillingErrorPage.jsx` matches what actually happened — in
particular that `unknown-status`/`webhook-delay` never claim a failure when Razorpay's real state
is still unknown.

## Known, disclosed limitations to re-check here

- AI "streaming" in the hosted app is not real token-by-token streaming — `aiGateway` is a
  request/response Cloud Function, so `GeminiAdapter.stream()` delivers the full answer in one
  chunk (see the comment in flowblocks.html above the `stream()` override). Confirm this reads as
  acceptable UX before shipping, or plan a follow-up SSE-based endpoint if not.
- Exact Razorpay Invoice entity field names in `functions/invoices.js`
  (`short_url`, `tax_amount`, `billing_start`/`billing_end`, etc.) are written from documentation,
  not a live payload. Log the raw `invoice.paid` body once in test mode and diff it against that
  file before trusting the parsed fields in production.
- `functions/billing.js` cancellation logic treats "has a charge occurred" as
  `status === 'active' && currentStart <= now`; confirm this matches Razorpay's actual field
  values for a subscription that's mid-trial vs. one that's already had its first charge.

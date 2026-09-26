# Cloud Functions Architecture (Beta Preview)

Firebase Cloud Functions v2 configured in region `us-central1`.

## Endpoints

1. **`serviceHealth`** (`onCall`): Authenticated smoke test verifying Firebase Admin and Auth context.
2. **`aiGateway`** (`onCall`): Future privileged AI proxy with server-authoritative token metering and Google Gemini API key custody.
3. **`getUsage` / `recordUsage`** (`onCall`): Usage metering service for tracking AI tokens, operations, and storage limits.
4. **`createBillingOrder` / `verifyPayment`** (`onCall`): Razorpay checkout integration for plan upgrades (`pro`, `max`).
5. **`razorpayWebhook`** (`onRequest`): Webhook processor with HMAC-SHA256 signature verification (`x-razorpay-signature`).
6. **`validateCoupon`** (`onCall`): Promotional code verification and redemption service.

## Security Directives
- **Zero Client Trust**: All future functions must verify Firebase ID tokens or webhook signatures server-side.
- **Authoritative Membership**: Derive workspace membership strictly from `workspaces/{workspaceId}/members/{uid}` records in Firestore. Never trust a browser-supplied workspace ID, plan, or price.
- **Secret Custody**: Keep Razorpay and Gemini secrets strictly in Firebase Secret Manager, never bundled in the frontend client.

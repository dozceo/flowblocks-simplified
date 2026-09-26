import { onCall, HttpsError } from 'firebase-functions/v2/https';

/**
 * AI Gateway callable function (placeholder for future backend proxying).
 * Validates caller authentication and plan entitlements before forwarding
 * requests to Google Gemini or custom models.
 */
export const aiGateway = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required to access AI services.');
  }

  // Future integration: verify user's plan in Firestore or custom claims
  // and proxy prompt through server-side Gemini client with usage limits.
  return {
    status: 'beta_notice',
    message: 'Server-side AI Gateway is in preview. Client-side Gemini integration remains active for beta.'
  };
});

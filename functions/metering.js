import { onCall, HttpsError } from 'firebase-functions/v2/https';

/**
 * Usage metering callable functions (placeholder for token and feature consumption tracking).
 */
export const getUsage = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }

  // Future integration: query usage aggregation collection in Firestore
  return {
    uid: request.auth.uid,
    period: new Date().toISOString().slice(0, 7),
    aiTokensUsed: 0,
    aiRequestsCount: 0
  };
});

export const recordUsage = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }

  // Future integration: increment counters transactionally in Firestore
  return {
    success: true,
    recordedAt: Date.now()
  };
});

import { onCall, HttpsError } from 'firebase-functions/v2/https';

/**
 * Coupon and promo code validation callable function.
 */
export const validateCoupon = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }

  const { code } = request.data || {};
  if (!code || typeof code !== 'string') {
    throw new HttpsError('invalid-argument', 'Coupon code is required.');
  }

  // Future integration: query coupons collection in Firestore
  // Check expiration, max redemptions, plan restrictions.
  return {
    valid: false,
    code: code.toUpperCase().trim(),
    message: 'Coupons are not active during public beta.'
  };
});

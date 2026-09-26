import { onCall, HttpsError } from 'firebase-functions/v2/https';

/**
 * Razorpay Billing callable functions (architecture placeholder).
 * Handles server-side order generation and signature verification.
 */
export const createBillingOrder = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }

  const { plan } = request.data || {};
  if (!['pro', 'max'].includes(plan)) {
    throw new HttpsError('invalid-argument', 'Invalid plan selected.');
  }

  // Future integration: instantiate Razorpay SDK with secure server keys
  // and create order in INR.
  return {
    orderId: `order_mock_${Date.now()}`,
    currency: 'INR',
    amount: plan === 'pro' ? 99900 : 249900,
    plan
  };
});

export const verifyPayment = onCall({ region: 'us-central1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }

  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = request.data || {};
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    throw new HttpsError('invalid-argument', 'Missing payment verification details.');
  }

  // Future integration: HMAC SHA256 verification using Razorpay key secret
  // and upgrading user's plan in Firestore `users/{uid}`.
  return {
    verified: false,
    message: 'Billing verification is disabled in public beta preview.'
  };
});

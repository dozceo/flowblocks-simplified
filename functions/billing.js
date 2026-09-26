import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { getFirestore } from 'firebase-admin/firestore';
import crypto from 'node:crypto';
import Razorpay from 'razorpay';

/**
 * Razorpay Standard Checkout: server-side order creation and payment
 * signature verification. Keys are stored as Cloud Functions secrets
 * (never exposed to the client) and set via `firebase functions:secrets:set`.
 */
const RAZORPAY_KEY_ID = defineSecret('RAZORPAY_KEY_ID');
const RAZORPAY_KEY_SECRET = defineSecret('RAZORPAY_KEY_SECRET');

const PLAN_AMOUNTS_PAISE = { pro: 99900, max: 249900 };

function getSecret(secret, envKey) {
  try {
    const val = secret.value();
    if (val) return val;
  } catch (_) {}
  return process.env[envKey] || '';
}

function razorpayClient() {
  const key_id = getSecret(RAZORPAY_KEY_ID, 'RAZORPAY_KEY_ID');
  const key_secret = getSecret(RAZORPAY_KEY_SECRET, 'RAZORPAY_KEY_SECRET');
  return new Razorpay({ key_id, key_secret });
}

export const createBillingOrder = onCall({
  region: 'us-central1',
  cors: true,
  secrets: [RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET]
}, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }

  const { plan } = request.data || {};
  const amount = PLAN_AMOUNTS_PAISE[plan];
  if (!amount) {
    throw new HttpsError('invalid-argument', 'Invalid plan selected.');
  }
  if (amount < 100) {
    throw new HttpsError('invalid-argument', 'Amount must be at least 100 paise.');
  }

  const receipt = `fb_${request.auth.uid}_${Date.now()}`.slice(0, 40);

  let order;
  try {
    order = await razorpayClient().orders.create({
      amount,
      currency: 'INR',
      receipt,
      notes: { uid: request.auth.uid, plan }
    });
  } catch (err) {
    if (err?.statusCode === 401) {
      throw new HttpsError('permission-denied', 'Razorpay authentication failed.');
    }
    throw new HttpsError('internal', 'Could not create Razorpay order.');
  }

  await getFirestore().collection('billingOrders').doc(order.id).set({
    uid: request.auth.uid,
    plan,
    amount,
    currency: 'INR',
    status: 'created',
    createdAt: Date.now()
  });

  return { orderId: order.id, amount, currency: 'INR', plan };
});

export const verifyPayment = onCall({
  region: 'us-central1',
  cors: true,
  secrets: [RAZORPAY_KEY_SECRET]
}, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in required.');
  }

  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = request.data || {};
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    throw new HttpsError('invalid-argument', 'Missing payment verification details.');
  }

  const keySecret = getSecret(RAZORPAY_KEY_SECRET, 'RAZORPAY_KEY_SECRET');
  const expectedSignature = crypto
    .createHmac('sha256', keySecret)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  const signaturesMatch = expectedSignature.length === razorpay_signature.length &&
    crypto.timingSafeEqual(Buffer.from(expectedSignature), Buffer.from(razorpay_signature));

  if (!signaturesMatch) {
    throw new HttpsError('invalid-argument', 'Signature verification failed.');
  }

  const db = getFirestore();
  const orderRef = db.collection('billingOrders').doc(razorpay_order_id);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists) {
    throw new HttpsError('not-found', 'Order not found.');
  }

  const orderData = orderSnap.data();
  if (orderData.uid !== request.auth.uid) {
    throw new HttpsError('permission-denied', 'Order does not belong to this user.');
  }
  if (orderData.status === 'paid') {
    return { verified: true, plan: orderData.plan };
  }

  await Promise.all([
    orderRef.update({ status: 'paid', paymentId: razorpay_payment_id, verifiedAt: Date.now() }),
    db.collection('users').doc(request.auth.uid).update({ plan: orderData.plan, updatedAt: new Date() })
  ]);

  return { verified: true, plan: orderData.plan };
});

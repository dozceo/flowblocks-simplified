import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import Razorpay from 'razorpay';
import { PLAN_DEFS, TRIAL_MS, isPaidTier, effectivePlan } from './plans.js';

/**
 * Razorpay Subscriptions integration. Keys live only as Cloud Functions secrets — the browser
 * never sees RAZORPAY_KEY_SECRET, and the publishable RAZORPAY_KEY_ID is handed back to the
 * client only inside a callable response (never bundled at build time), matching
 * "route all AI/billing calls through authenticated Cloud Functions."
 */
const RAZORPAY_KEY_ID = defineSecret('RAZORPAY_KEY_ID');
const RAZORPAY_KEY_SECRET = defineSecret('RAZORPAY_KEY_SECRET');

function getSecret(secret, envKey) {
  try { const val = secret.value(); if (val) return val; } catch (_) { /* not bound in this env */ }
  return process.env[envKey] || '';
}

function razorpayClient() {
  return new Razorpay({
    key_id: getSecret(RAZORPAY_KEY_ID, 'RAZORPAY_KEY_ID'),
    key_secret: getSecret(RAZORPAY_KEY_SECRET, 'RAZORPAY_KEY_SECRET')
  });
}

/** Razorpay Plans are immutable price+interval objects meant to be created once and reused.
 * The id is cached in billingConfig/razorpayPlans so repeated calls never create duplicates —
 * a Firestore transaction closes the create-race between concurrent cold-start invocations. */
async function getOrCreatePlanId(db, rzp, tier) {
  const ref = db.collection('billingConfig').doc('razorpayPlans');
  const existing = await ref.get();
  const cached = existing.exists ? existing.data()[tier] : null;
  if (cached) return cached;

  const def = PLAN_DEFS[tier];
  const plan = await rzp.plans.create({
    period: 'monthly',
    interval: 1,
    item: { name: `FlowBlocks ${def.label}`, amount: def.amountPaise, currency: 'INR' },
    notes: { tier }
  });
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists && snap.data()[tier]) return; // someone else won the race
    tx.set(ref, { [tier]: plan.id }, { merge: true });
  });
  return plan.id;
}

/** A Razorpay Customer keeps subscriptions attached to one billing identity per uid and lets
 * Razorpay auto-email invoice receipts (customer_notify) without us running a mail pipeline. */
async function getOrCreateCustomerId(db, rzp, uid, email, name) {
  const userRef = db.collection('users').doc(uid);
  const userSnap = await userRef.get();
  const existing = userSnap.data()?.razorpayCustomerId;
  if (existing) return existing;
  const customer = await rzp.customers.create({ name: name || email || uid, email: email || undefined, notes: { uid } });
  await userRef.set({ razorpayCustomerId: customer.id }, { merge: true });
  return customer.id;
}

export const startSubscription = onCall({
  region: 'us-central1',
  cors: true,
  secrets: [RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET]
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const uid = request.auth.uid;
  const { tier, trial } = request.data || {};
  if (!isPaidTier(tier)) throw new HttpsError('invalid-argument', 'Choose Pro or Max.');
  const wantsTrial = trial === true;

  const db = getFirestore();
  const userRef = db.collection('users').doc(uid);
  const subRef = db.collection('subscriptions').doc(uid);
  const [userSnap, subSnap] = await Promise.all([userRef.get(), subRef.get()]);
  const user = userSnap.data() || {};
  const existingSub = subSnap.exists ? subSnap.data() : null;

  if (wantsTrial && user.trialUsed) {
    throw new HttpsError('failed-precondition', 'The seven-day trial has already been used on this account. Subscribe directly instead.');
  }

  // Idempotency: a double-click or page refresh must never create a second Razorpay
  // subscription. If one is already created/authenticated/active for the SAME tier, hand back
  // the same record instead of calling Razorpay again.
  if (existingSub && existingSub.razorpaySubscriptionId && ['created', 'authenticated', 'active'].includes(existingSub.status)) {
    if (existingSub.tier === tier) {
      return {
        subscriptionId: existingSub.razorpaySubscriptionId,
        keyId: getSecret(RAZORPAY_KEY_ID, 'RAZORPAY_KEY_ID'),
        tier: existingSub.tier,
        trial: existingSub.trial,
        startAt: existingSub.startAt,
        reused: true
      };
    }
    if (existingSub.status === 'active' && !existingSub.trial) {
      throw new HttpsError('failed-precondition', 'You already have an active subscription. Cancel it from Billing before switching plans.');
    }
    // Switching tiers mid-trial: cancel the untouched (uncharged) old subscription immediately
    // and carry the ORIGINAL trial start forward — "switching tiers does not restart the trial."
    const rzp = razorpayClient();
    try { await rzp.subscriptions.cancel(existingSub.razorpaySubscriptionId, { cancel_at_cycle_end: false }); } catch (_) { /* already gone at Razorpay */ }
  }

  const rzp = razorpayClient();
  const planId = await getOrCreatePlanId(db, rzp, tier);
  const customerId = await getOrCreateCustomerId(db, rzp, uid, request.auth.token.email, request.auth.token.name);

  const now = Date.now();
  const trialStartedAt = wantsTrial ? (existingSub?.trial ? existingSub.trialStartedAt : now) : null;
  const startAtMs = wantsTrial ? (trialStartedAt + TRIAL_MS) : null;

  const subscription = await rzp.subscriptions.create({
    plan_id: planId,
    customer_id: customerId,
    customer_notify: 1,
    total_count: 1200, // ~100 years of monthly cycles; Razorpay requires a bound, this approximates "until cancelled"
    quantity: 1,
    start_at: wantsTrial ? Math.floor(startAtMs / 1000) : undefined,
    notes: { uid, tier, trial: wantsTrial ? 'yes' : 'no' }
  });

  await subRef.set({
    uid,
    razorpaySubscriptionId: subscription.id,
    razorpayPlanId: planId,
    razorpayCustomerId: customerId,
    tier,
    trial: wantsTrial,
    trialStartedAt: trialStartedAt || null,
    status: subscription.status || 'created',
    startAt: wantsTrial ? startAtMs : now,
    currentStart: subscription.current_start ? subscription.current_start * 1000 : null,
    currentEnd: subscription.current_end ? subscription.current_end * 1000 : null,
    chargeAt: subscription.charge_at ? subscription.charge_at * 1000 : (wantsTrial ? startAtMs : now),
    amountPaise: PLAN_DEFS[tier].amountPaise,
    cancelAtCycleEnd: false,
    cancelledAt: null,
    lastEventCreatedAt: 0,
    createdAt: existingSub?.createdAt || now,
    updatedAt: now
  }, { merge: false });

  await userRef.set({
    pendingTier: tier,
    pendingTrial: wantsTrial,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });

  return {
    subscriptionId: subscription.id,
    keyId: getSecret(RAZORPAY_KEY_ID, 'RAZORPAY_KEY_ID'),
    tier,
    trial: wantsTrial,
    startAt: wantsTrial ? startAtMs : now,
    reused: false
  };
});

export const cancelSubscription = onCall({
  region: 'us-central1',
  cors: true,
  secrets: [RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET]
}, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const uid = request.auth.uid;
  const db = getFirestore();
  const subRef = db.collection('subscriptions').doc(uid);
  const subSnap = await subRef.get();
  if (!subSnap.exists) throw new HttpsError('not-found', 'No subscription to cancel.');
  const sub = subSnap.data();
  if (['cancelled', 'completed', 'expired'].includes(sub.status)) {
    return { cancelled: true, alreadyCancelled: true, effectiveAt: sub.cancelledAt || Date.now() };
  }

  // Nothing has been charged yet (still before day 8, or Razorpay hasn't authenticated the
  // mandate) — cancel immediately so the scheduled first charge never fires. Otherwise cancel
  // at the end of the paid period the customer already covered.
  const hasCharged = sub.status === 'active' && sub.currentStart && sub.currentStart <= Date.now();
  const cancelAtCycleEnd = hasCharged;
  const rzp = razorpayClient();
  const result = await rzp.subscriptions.cancel(sub.razorpaySubscriptionId, { cancel_at_cycle_end: cancelAtCycleEnd });
  const effectiveAt = cancelAtCycleEnd ? (sub.currentEnd || Date.now()) : Date.now();

  await subRef.set({
    cancelRequestedAt: Date.now(),
    cancelAtCycleEnd,
    status: result.status || sub.status,
    updatedAt: Date.now()
  }, { merge: true });

  if (!cancelAtCycleEnd) {
    // No charge occurred; the webhook for this cancellation may lag, so drop access now rather
    // than leave the customer looking "still trialing" after they explicitly cancelled. An admin
    // comp (compPlan) is kept.
    const userRef = db.collection('users').doc(uid);
    const compPlan = (await userRef.get()).data()?.compPlan;
    await userRef.set({
      plan: effectivePlan(compPlan, 'free'), planStatus: 'cancelled', updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
  }

  return { cancelled: true, alreadyCancelled: false, effectiveAt, cancelAtCycleEnd };
});

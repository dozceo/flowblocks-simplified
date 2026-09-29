import { onRequest } from 'firebase-functions/v2/https';
import { effectivePlan } from './plans.js';
import { defineSecret } from 'firebase-functions/params';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import crypto from 'node:crypto';
import { recordInvoiceFromWebhook } from './invoices.js';

const RAZORPAY_WEBHOOK_SECRET = defineSecret('RAZORPAY_WEBHOOK_SECRET');

function getSecret(secret, envKey) {
  try { const val = secret.value(); if (val) return val; } catch (_) { /* not bound in this env */ }
  return process.env[envKey] || '';
}

/** Mirrors the Razorpay SDK's `client.utility.verify_webhook_signature()`: HMAC-SHA256 of the
 * *raw* body bytes (never the re-serialized JSON, which can byte-for-byte differ) with the
 * webhook secret, hex digest, timing-safe compared against X-Razorpay-Signature. */
function verifySignature(rawBody, signature, secret) {
  if (!signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Razorpay does not put a stable event id in the JSON body itself; it sends one in the
 * X-Razorpay-Event-Id header instead. Falling back to a hash of the raw body still de-dupes an
 * exact-byte redelivery if that header is ever absent from a given account/webhook version. */
function eventIdFor(req) {
  const header = req.headers['x-razorpay-event-id'];
  if (header) return String(header);
  return `body:${crypto.createHash('sha256').update(req.rawBody).digest('hex')}`;
}

/** True if this event is a stale/out-of-order redelivery relative to what we've already applied
 * to this subscription. Guards against a delayed retry of an old event overwriting newer state. */
function isStale(subDoc, eventCreatedAtMs) {
  return !!subDoc && typeof subDoc.lastEventCreatedAt === 'number' && eventCreatedAtMs <= subDoc.lastEventCreatedAt;
}

async function applySubscriptionState(db, uid, subscriptionEntity, eventCreatedAtMs, patch) {
  const subRef = db.collection('subscriptions').doc(uid);
  const userRef = db.collection('users').doc(uid);
  await db.runTransaction(async (tx) => {
    const [subSnap, userSnap] = await Promise.all([tx.get(subRef), tx.get(userRef)]);
    const sub = subSnap.exists ? subSnap.data() : null;
    if (isStale(sub, eventCreatedAtMs)) return; // an older, out-of-order retry — ignore it
    // An admin comp (users.compPlan) survives billing events: renewals, cancellations and halts
    // only move the plan when they'd leave the user at least as well off as the comp.
    const userPatch = 'plan' in patch.user ? { ...patch.user, plan: effectivePlan(userSnap.data()?.compPlan, patch.user.plan) } : patch.user;
    tx.set(subRef, {
      status: subscriptionEntity.status,
      currentStart: subscriptionEntity.current_start ? subscriptionEntity.current_start * 1000 : sub?.currentStart ?? null,
      currentEnd: subscriptionEntity.current_end ? subscriptionEntity.current_end * 1000 : sub?.currentEnd ?? null,
      chargeAt: subscriptionEntity.charge_at ? subscriptionEntity.charge_at * 1000 : sub?.chargeAt ?? null,
      lastEventCreatedAt: eventCreatedAtMs,
      updatedAt: Date.now(),
      ...patch.sub
    }, { merge: true });
    tx.set(userRef, { updatedAt: FieldValue.serverTimestamp(), ...userPatch }, { merge: true });
  });
}

async function handleAuthenticated(db, entity, createdAtMs) {
  const uid = entity.notes?.uid;
  const tier = entity.notes?.tier;
  if (!uid || !tier) return;
  const subSnap = await db.collection('subscriptions').doc(uid).get();
  const trial = subSnap.exists ? !!subSnap.data().trial : entity.notes?.trial === 'yes';
  // Mandate authorized, ₹0 charged for a trial — this is the moment access unlocks, per spec
  // ("benefits unlock ... from a server-recorded start time"), independent of the day-8 charge.
  await applySubscriptionState(db, uid, entity, createdAtMs, {
    sub: {},
    user: {
      plan: tier,
      planStatus: trial ? 'trialing' : 'active',
      subscriptionId: entity.id,
      trialUsed: true,
      trialPlan: trial ? tier : FieldValue.delete(),
      pendingTier: FieldValue.delete(),
      pendingTrial: FieldValue.delete()
    }
  });
  if (trial) {
    const start = subSnap.exists ? subSnap.data().trialStartedAt : createdAtMs;
    await db.collection('users').doc(uid).set({
      trialStartedAt: start,
      trialEndsAt: entity.charge_at ? entity.charge_at * 1000 : null
    }, { merge: true });
  }
}

async function handleActivated(db, entity, createdAtMs) {
  const uid = entity.notes?.uid;
  if (!uid) return;
  await applySubscriptionState(db, uid, entity, createdAtMs, {
    sub: {},
    user: { plan: entity.notes?.tier, planStatus: 'active' }
  });
}

async function handleCharged(db, entity, createdAtMs) {
  const uid = entity.notes?.uid;
  if (!uid) return;
  await applySubscriptionState(db, uid, entity, createdAtMs, {
    sub: {},
    user: { plan: entity.notes?.tier, planStatus: 'active' }
  });
}

async function handleCancelled(db, entity, createdAtMs) {
  const uid = entity.notes?.uid;
  if (!uid) return;
  await applySubscriptionState(db, uid, entity, createdAtMs, {
    sub: { cancelledAt: Date.now() },
    user: { plan: 'free', planStatus: 'cancelled' }
  });
}

async function handleHalted(db, entity, createdAtMs) {
  const uid = entity.notes?.uid;
  if (!uid) return;
  // Razorpay gave up retrying a failed recurring charge. Move to Free, but never touch project
  // data — existing work stays exactly as-is, only new over-limit actions get blocked again.
  await applySubscriptionState(db, uid, entity, createdAtMs, {
    sub: {},
    user: { plan: 'free', planStatus: 'halted' }
  });
}

async function handlePaymentFailed(db, entity) {
  const uid = entity.notes?.uid;
  if (!uid) return;
  // A single failed charge is not yet a verdict — Razorpay will retry per its own schedule and
  // only fires subscription.halted once it truly gives up. Surface "uncertain", not "failed".
  await db.collection('subscriptions').doc(uid).set({
    lastPaymentFailure: { reason: entity.error_description || entity.error_reason || 'unknown', at: Date.now() }
  }, { merge: true });
}

/** Exported for the emulator test (functions/billing.emulator.mjs) — not a Cloud Function. */
export { applySubscriptionState };

const HANDLERS = {
  'subscription.authenticated': (db, p, t) => handleAuthenticated(db, p.subscription.entity, t),
  'subscription.activated': (db, p, t) => handleActivated(db, p.subscription.entity, t),
  'subscription.charged': (db, p, t) => handleCharged(db, p.subscription.entity, t),
  'subscription.cancelled': (db, p, t) => handleCancelled(db, p.subscription.entity, t),
  'subscription.halted': (db, p, t) => handleHalted(db, p.subscription.entity, t),
  'payment.failed': (db, p) => handlePaymentFailed(db, p.payment.entity),
  'invoice.paid': (db, p) => recordInvoiceFromWebhook(db, p.invoice.entity)
};

export const razorpayWebhook = onRequest({
  region: 'us-central1',
  cors: false,
  secrets: [RAZORPAY_WEBHOOK_SECRET]
}, async (req, res) => {
  if (req.method !== 'POST') { res.status(405).send('Method Not Allowed'); return; }

  const secret = getSecret(RAZORPAY_WEBHOOK_SECRET, 'RAZORPAY_WEBHOOK_SECRET');
  if (!secret) { res.status(501).json({ error: 'Webhook secret is not configured.' }); return; }

  const signature = req.headers['x-razorpay-signature'];
  if (!verifySignature(req.rawBody, signature, secret)) {
    res.status(400).json({ error: 'Invalid webhook signature.' });
    return;
  }

  const body = req.body || {};
  const eventType = body.event;
  const createdAtMs = (body.created_at || Math.floor(Date.now() / 1000)) * 1000;
  const db = getFirestore();
  const eventId = eventIdFor(req);

  try {
    // Idempotency ledger: a transactional get+set means two concurrent redeliveries of the exact
    // same event can never both pass — the second always sees the first's write and bails out.
    const claimed = await db.runTransaction(async (tx) => {
      const ref = db.collection('webhookEvents').doc(eventId);
      const snap = await tx.get(ref);
      if (snap.exists) return false;
      tx.set(ref, { type: eventType, receivedAt: Date.now() });
      return true;
    });

    if (claimed) {
      const handler = HANDLERS[eventType];
      if (handler) await handler(db, body.payload || {}, createdAtMs);
      // Unrecognized event types (e.g. future Razorpay additions, invoice.expired,
      // invoice.partially_paid) are acknowledged but intentionally no-ops — reconciliation for
      // those goes through the Razorpay API/dashboard rather than a guessed handler here.
    }
    res.status(200).json({ received: true, duplicate: !claimed });
  } catch (error) {
    // Returning 5xx tells Razorpay to retry with backoff, per their documented redelivery
    // behavior — safe because every handler above is idempotent.
    res.status(500).json({ error: 'Webhook processing error.' });
  }
});

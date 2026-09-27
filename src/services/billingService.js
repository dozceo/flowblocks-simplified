import { httpsCallable } from 'firebase/functions';
import { collection, doc, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db, functions } from '../firebase/config.js';

const CHECKOUT_SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

function call(name, data) {
  if (!functions) return Promise.reject(new Error('Billing is unavailable right now.'));
  return httpsCallable(functions, name)(data).then((res) => res.data);
}

/** Loads the official Razorpay Checkout script exactly once. FlowBlocks never builds its own
 * card/UPI/bank form — this is the only place authorization credentials are ever entered. */
export function loadRazorpayCheckout() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${CHECKOUT_SCRIPT_SRC}"]`);
    if (existing) { existing.addEventListener('load', () => resolve()); existing.addEventListener('error', () => reject(new Error('Could not load Razorpay Checkout.'))); return; }
    const script = document.createElement('script');
    script.src = CHECKOUT_SCRIPT_SRC;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load Razorpay Checkout.'));
    document.body.appendChild(script);
  });
}

/** Starts (or idempotently reuses) a Razorpay Subscription for the given tier. Returns everything
 * the Payment page needs to render exact terms and open Checkout. */
export const startSubscription = (tier, trial) => call('startSubscription', { tier, trial });

export const cancelSubscription = () => call('cancelSubscription');

/** Opens the official Razorpay subscription Checkout. `onSuccess`/`onFailure` only drive local UI
 * state (e.g. navigate to the processing page) — actual entitlement changes always come from the
 * server-verified webhook, never from this callback alone. */
export function openSubscriptionCheckout({ keyId, subscriptionId, tier, user, onSuccess, onFailure, onDismiss }) {
  const rzp = new window.Razorpay({
    key: keyId,
    subscription_id: subscriptionId,
    name: 'FlowBlocks',
    description: `${tier === 'max' ? 'Max' : 'Pro'} plan subscription`,
    prefill: { email: user?.email || '', name: user?.displayName || '' },
    theme: { color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#0071e3' },
    handler: (response) => onSuccess?.(response),
    modal: { ondismiss: () => onDismiss?.() }
  });
  rzp.on('payment.failed', (response) => onFailure?.(response?.error || { description: 'Payment failed.' }));
  rzp.open();
}

export function watchSubscription(uid, cb) {
  if (!db) return () => {};
  return onSnapshot(doc(db, 'subscriptions', uid), (snap) => cb(snap.exists() ? snap.data() : null));
}

export function watchAiUsage(uid, cb) {
  if (!db) return () => {};
  return onSnapshot(doc(db, 'aiUsage', uid), (snap) => cb(snap.exists() ? snap.data() : null));
}

export function watchInvoices(uid, cb) {
  if (!db) return () => {};
  const q = query(collection(db, 'invoices'), where('uid', '==', uid), orderBy('createdAt', 'desc'));
  return onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
}

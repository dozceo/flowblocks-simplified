/* Comp grants vs billing events, against the Firestore emulator (Admin SDK, so rules don't apply):
 * the real webhook state transaction (applySubscriptionState) and the real admin grant
 * (setCompPlan).
 *
 *   npm run test:billing   (from the repo root; starts the Firestore emulator itself) */
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { applySubscriptionState } from './webhooks.js';
import { setCompPlan } from './adminUsers.js';

process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
initializeApp({ projectId: 'demo-flowblocks' });
const db = getFirestore();
const ok = (m) => console.log(`ok  ${m}`);
const user = async (uid) => (await db.collection('users').doc(uid).get()).data();
let t = 1000;
const event = (uid, patch) => applySubscriptionState(db, uid, { status: 'active', current_start: 1, current_end: 2 }, t++, patch);

// A paying Pro user gets comped to Max: renewals and even cancellation keep Max.
await db.collection('users').doc('u1').set({ plan: 'free' });
await event('u1', { sub: { tier: 'pro', status: 'active' }, user: { plan: 'pro', planStatus: 'active' } });
assert.equal((await user('u1')).plan, 'pro');
let r = await setCompPlan(db, 'u1', 'max', 'admin');
assert.deepEqual(r, { plan: 'max', compPlan: 'max', billingPlan: 'pro' });
assert.equal((await user('u1')).plan, 'max');
await event('u1', { sub: {}, user: { plan: 'pro', planStatus: 'active' } }); // subscription.charged
assert.equal((await user('u1')).plan, 'max', 'renewal did not override the comp');
await event('u1', { sub: { status: 'cancelled' }, user: { plan: 'free', planStatus: 'cancelled' } });
assert.equal((await user('u1')).plan, 'max', 'cancellation did not override the comp');
assert.equal((await user('u1')).planStatus, 'cancelled', 'billing status still recorded');
ok('comp survives renewal and cancellation');

// Revoking the comp falls back to what billing pays for — nothing here, so Free.
r = await setCompPlan(db, 'u1', 'free', 'admin');
assert.equal(r.plan, 'free');
assert.equal((await user('u1')).compPlan, undefined);
ok('revoking a comp falls back to the billing plan');

// Revoking while a subscription is active falls back to the paid tier, not Free.
await db.collection('users').doc('u2').set({ plan: 'free' });
await db.collection('subscriptions').doc('u2').set({ tier: 'pro', status: 'active' });
await setCompPlan(db, 'u2', 'max', 'admin');
r = await setCompPlan(db, 'u2', 'free', 'admin');
assert.equal(r.plan, 'pro');
assert.equal((await user('u2')).plan, 'pro');
ok('revoking with an active subscription keeps the paid tier');

// A comp lower than what the user pays for doesn't downgrade them.
await db.collection('users').doc('u3').set({ plan: 'max' });
await db.collection('subscriptions').doc('u3').set({ tier: 'max', status: 'active' });
r = await setCompPlan(db, 'u3', 'pro', 'admin');
assert.equal(r.plan, 'max');
await event('u3', { sub: {}, user: { plan: 'max', planStatus: 'active' } });
assert.equal((await user('u3')).plan, 'max');
ok('a lower comp never downgrades a paying user');

assert.equal(await setCompPlan(db, 'nobody', 'max', 'admin'), null);
ok('unknown user is reported, not created');
console.log('all billing checks passed');
process.exit(0);

/* Admin 2FA attempts against the Firestore emulator (Admin SDK): the shared transactional
 * consumeTotpAttempt used by both adminTotpVerify and adminTotpReset.
 *
 *   npm run test:admin   (from the repo root; starts the Firestore emulator itself) */
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import * as OTPAuth from 'otpauth';
import { consumeTotpAttempt } from './admin.js';

process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
initializeApp({ projectId: 'demo-flowblocks' });
const db = getFirestore();
const ok = (m) => console.log(`ok  ${m}`);

const secret = new OTPAuth.Secret({ size: 20 });
const totp = new OTPAuth.TOTP({ secret, algorithm: 'SHA1', digits: 6, period: 30 });
const email = 'admin@example.test';
const now = Date.parse('2026-09-29T10:00:00Z');
const codeAt = (t) => totp.generate({ timestamp: t });
const wrong = (c) => String((Number(c) + 1) % 1e6).padStart(6, '0');
const reset = (id) => db.collection('adminAuth').doc(id).set({ secret: secret.base32, confirmed: true, failedAttempts: 0, lockoutUntil: 0 });
const doc = async (id) => (await db.collection('adminAuth').doc(id).get()).data();

// A valid code works once; replaying it in the same window counts as a failure.
await reset('a');
assert.equal((await consumeTotpAttempt(db, 'a', codeAt(now), email, now)).ok, true);
assert.equal((await consumeTotpAttempt(db, 'a', codeAt(now), email, now + 1000)).ok, false);
ok('valid code accepted once; replay refused');

// Three failures lock the account out, even for a correct code, until the backoff ends.
await consumeTotpAttempt(db, 'a', wrong(codeAt(now)), email, now + 2000);
await consumeTotpAttempt(db, 'a', wrong(codeAt(now)), email, now + 3000);
assert.equal((await doc('a')).failedAttempts, 3);
await assert.rejects(consumeTotpAttempt(db, 'a', codeAt(now + 35_000), email, now + 4000), (e) => e.code === 'resource-exhausted');
assert.equal((await consumeTotpAttempt(db, 'a', codeAt(now + 60_000), email, now + 60_000)).ok, true, 'fresh code after the lockout');
ok('lockout after 3 failures, lifted after the backoff');

// A parallel burst can't all slip past the lockout (the old read-then-write check could).
await reset('b');
const burst = await Promise.allSettled(Array.from({ length: 20 }, () => consumeTotpAttempt(db, 'b', wrong(codeAt(now)), email, now)));
const evaluated = burst.filter((r) => r.status === 'fulfilled').length;
const lockedOut = burst.filter((r) => r.status === 'rejected' && r.reason?.code === 'resource-exhausted').length;
assert.ok(evaluated <= 3, `only 3 guesses may be evaluated before lockout, got ${evaluated}`);
assert.equal(evaluated + lockedOut, 20);
ok(`parallel burst: ${evaluated} guesses evaluated, ${lockedOut} locked out`);

await assert.rejects(consumeTotpAttempt(db, 'nobody', '123456', email, now), (e) => e.code === 'failed-precondition');
ok('not enrolled → failed-precondition');
console.log('all admin checks passed');
process.exit(0);

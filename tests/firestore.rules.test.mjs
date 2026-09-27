import test, { before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-flowblocks',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') }
  });
  await env.clearFirestore();
});
after(async () => { if (env) await env.cleanup(); });

test('owner bootstrap and project revision rules', async () => {
  const alice = env.authenticatedContext('alice').firestore();
  const bob = env.authenticatedContext('bob').firestore();
  const workspaceId = 'personal_alice';
  const batch = writeBatch(alice);
  batch.set(doc(alice, 'users', 'alice'), {
    uid: 'alice', email: 'alice@example.test', displayName: '', personalWorkspaceId: workspaceId,
    plan: 'free', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
  batch.set(doc(alice, 'workspaces', workspaceId), {
    ownerUid: 'alice', name: 'Personal workspace', kind: 'personal',
    createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  });
  batch.set(doc(alice, 'workspaces', workspaceId, 'members', 'alice'), {
    uid: 'alice', role: 'owner', createdAt: serverTimestamp()
  });
  await assertSucceeds(batch.commit());

  const projectRef = doc(alice, 'projects', 'test-project');
  const state = JSON.stringify({ graph: { nodes: [], edges: [] } });
  const counts = { nodeCount: 0, nodeEdgeCount: 0, versionCount: 0 };
  await assertSucceeds(setDoc(projectRef, {
    ownerUid: 'alice', workspaceId, name: 'Test', serializedState: state,
    revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: Date.now(), ...counts
  }));
  await assertSucceeds(getDoc(projectRef));
  await assertSucceeds(getDocs(query(collection(alice, 'projects'), where('workspaceId', '==', workspaceId))));
  await assertFails(getDoc(doc(bob, 'projects', 'test-project')));
  await assertFails(getDocs(query(collection(bob, 'projects'), where('workspaceId', '==', workspaceId))));
  await assertFails(setDoc(doc(bob, 'projects', 'stolen'), {
    ownerUid: 'bob', workspaceId, name: 'Stolen', serializedState: state,
    revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: Date.now(), ...counts
  }));
  await assertSucceeds(updateDoc(projectRef, { revision: 1, updatedAt: serverTimestamp(), updatedAtMs: Date.now(), ...counts }));
  await assertFails(updateDoc(projectRef, { revision: 1, updatedAt: serverTimestamp(), updatedAtMs: Date.now(), ...counts }));
  await assertFails(updateDoc(doc(bob, 'users', 'alice'), { plan: 'max', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(alice, 'users', 'alice'), { plan: 'max', updatedAt: serverTimestamp() }));
});

test('project block/connection and named-version limits are plan-enforced server-side', async () => {
  const alice = env.authenticatedContext('alice2').firestore();
  const workspaceId = 'personal_alice2';
  await assertSucceeds(setDoc(doc(alice, 'users', 'alice2'), {
    uid: 'alice2', email: 'a2@example.test', displayName: '', personalWorkspaceId: workspaceId,
    plan: 'free', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
  await assertSucceeds(setDoc(doc(alice, 'workspaces', workspaceId), {
    ownerUid: 'alice2', name: 'Personal workspace', kind: 'personal', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
  await assertSucceeds(setDoc(doc(alice, 'workspaces', workspaceId, 'members', 'alice2'), {
    uid: 'alice2', role: 'owner', createdAt: serverTimestamp()
  }));

  const base = { ownerUid: 'alice2', workspaceId, serializedState: '{}', revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: Date.now() };
  // Free: 100 blocks is fine, 101 is not, regardless of edge count.
  await assertSucceeds(setDoc(doc(alice, 'projects', 'free-ok'), { ...base, name: 'Free ok', nodeCount: 100, nodeEdgeCount: 100, versionCount: 0 }));
  await assertFails(setDoc(doc(alice, 'projects', 'free-over'), { ...base, name: 'Free over', nodeCount: 101, nodeEdgeCount: 101, versionCount: 0 }));
  // Free: 7 named versions is fine, 8 is not.
  await assertFails(setDoc(doc(alice, 'projects', 'free-versions'), { ...base, name: 'Free versions', nodeCount: 1, nodeEdgeCount: 1, versionCount: 8 }));

  // Client can never set its own plan — flip it the way the Admin SDK (webhook handler) would,
  // via a rules-disabled admin context, then re-verify the SAME client is still rules-checked.
  await assertFails(updateDoc(doc(alice, 'users', 'alice2'), { plan: 'pro' }));
  await env.withSecurityRulesDisabled(async (adminEnv) => {
    await adminEnv.firestore().collection('users').doc('alice2').set({ plan: 'pro' }, { merge: true });
  });

  // Pro: 6000 combined is fine, 6001 is not; named versions are unlimited.
  await assertSucceeds(setDoc(doc(alice, 'projects', 'pro-ok'), { ...base, name: 'Pro ok', nodeCount: 3000, nodeEdgeCount: 6000, versionCount: 50 }));
  await assertFails(setDoc(doc(alice, 'projects', 'pro-over'), { ...base, name: 'Pro over', nodeCount: 3001, nodeEdgeCount: 6001, versionCount: 0 }));

  await env.withSecurityRulesDisabled(async (adminEnv) => {
    await adminEnv.firestore().collection('users').doc('alice2').set({ plan: 'max' }, { merge: true });
  });
  // Max: no size or version limit at all.
  await assertSucceeds(setDoc(doc(alice, 'projects', 'max-ok'), { ...base, name: 'Max ok', nodeCount: 50000, nodeEdgeCount: 90000, versionCount: 500 }));
});

test('billing collections: client can only read its own subscription/usage/invoices, never write them', async () => {
  const alice = env.authenticatedContext('alice3').firestore();
  const bob = env.authenticatedContext('bob3').firestore();
  await env.withSecurityRulesDisabled(async (adminEnv) => {
    const db = adminEnv.firestore();
    await db.collection('subscriptions').doc('alice3').set({ uid: 'alice3', status: 'active', tier: 'pro' });
    await db.collection('aiUsage').doc('alice3').set({ periodStart: 0, periodEnd: 1, count: 3 });
    await db.collection('invoices').doc('inv_1').set({ uid: 'alice3', amountPaise: 9900 });
    await db.collection('webhookEvents').doc('evt_1').set({ type: 'subscription.charged' });
  });

  await assertSucceeds(getDoc(doc(alice, 'subscriptions', 'alice3')));
  await assertFails(getDoc(doc(bob, 'subscriptions', 'alice3')));
  await assertFails(setDoc(doc(alice, 'subscriptions', 'alice3'), { status: 'active' }, { merge: true }));

  await assertSucceeds(getDoc(doc(alice, 'aiUsage', 'alice3')));
  await assertFails(updateDoc(doc(alice, 'aiUsage', 'alice3'), { count: 9999 }));

  await assertSucceeds(getDocs(query(collection(alice, 'invoices'), where('uid', '==', 'alice3'))));
  await assertFails(getDocs(query(collection(bob, 'invoices'), where('uid', '==', 'alice3'))));

  await assertFails(getDoc(doc(alice, 'webhookEvents', 'evt_1')));
});

test('adminAuth and adminSessions are closed to every client, including the admin', async () => {
  const admin = env.authenticatedContext('admin-uid', { email: 'dozschizo@gmail.com', email_verified: true }).firestore();
  const stranger = env.authenticatedContext('stranger-uid', { email: 'someone@example.test', email_verified: true }).firestore();

  // adminAuth (the TOTP secret) is never readable or writable from any client — only the
  // Admin SDK inside functions/admin.js touches it.
  await assertFails(getDoc(doc(admin, 'adminAuth', 'admin-uid')));
  await assertFails(setDoc(doc(admin, 'adminAuth', 'admin-uid'), { secret: 'x' }));
  await assertFails(getDoc(doc(stranger, 'adminAuth', 'stranger-uid')));

  // adminSessions can be read by its own owner (so the client can check its expiry) but
  // never written by any client — only adminTotpVerify/adminLock write it.
  await assertSucceeds(getDoc(doc(admin, 'adminSessions', 'admin-uid')));
  await assertFails(setDoc(doc(admin, 'adminSessions', 'admin-uid'), { verifiedAt: Date.now(), expiresAt: Date.now() + 1000 }));
  await assertFails(getDoc(doc(stranger, 'adminSessions', 'admin-uid')));
});

test('adminConfig (Gemini key rotation metadata) is closed to every client, including the admin', async () => {
  const admin = env.authenticatedContext('admin-uid', { email: 'dozschizo@gmail.com', email_verified: true }).firestore();
  await env.withSecurityRulesDisabled(async (adminEnv) => {
    await adminEnv.firestore().collection('adminConfig').doc('geminiKey').set({ configured: true, updatedAt: Date.now() });
  });
  await assertFails(getDoc(doc(admin, 'adminConfig', 'geminiKey')));
  await assertFails(setDoc(doc(admin, 'adminConfig', 'geminiKey'), { configured: false }, { merge: true }));
});

import test, { before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';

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

/** Project create the way projectService does it: the project doc and a +1 on the owner's
 * projectQuota counter in one commit. `count` overrides the counter value written. */
async function createProjectDoc(db, uid, id, data, count) {
  const quotaRef = doc(db, 'projectQuota', uid);
  let current = 0;
  try { const q = await getDoc(quotaRef); current = q.exists() ? q.data().count : 0; } catch { /* stranger's quota */ }
  const batch = writeBatch(db);
  batch.set(doc(db, 'projects', id), data);
  batch.set(quotaRef, { count: count ?? current + 1, lastProjectId: id, updatedAt: serverTimestamp() });
  return batch.commit();
}

async function bootstrapUser(db, uid, plan = 'free') {
  const workspaceId = `personal_${uid}`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid), { uid, email: `${uid}@example.test`, displayName: '', personalWorkspaceId: workspaceId, plan: 'free', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(db, 'workspaces', workspaceId), { ownerUid: uid, name: 'Personal workspace', kind: 'personal', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  batch.set(doc(db, 'workspaces', workspaceId, 'members', uid), { uid, role: 'owner', createdAt: serverTimestamp() });
  await batch.commit();
  if (plan !== 'free') await env.withSecurityRulesDisabled((admin) => admin.firestore().collection('users').doc(uid).set({ plan }, { merge: true }));
  return workspaceId;
}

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
  await assertSucceeds(createProjectDoc(alice, 'alice', 'test-project', {
    ownerUid: 'alice', workspaceId, name: 'Test', serializedState: state,
    revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: Date.now(), ...counts
  }));
  await assertSucceeds(getDoc(projectRef));
  await assertSucceeds(getDocs(query(collection(alice, 'projects'), where('workspaceId', '==', workspaceId))));
  await assertFails(getDoc(doc(bob, 'projects', 'test-project')));
  await assertFails(getDocs(query(collection(bob, 'projects'), where('workspaceId', '==', workspaceId))));
  await assertFails(createProjectDoc(bob, 'bob', 'stolen', {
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
  await assertSucceeds(createProjectDoc(alice, 'alice2', 'free-ok', { ...base, name: 'Free ok', nodeCount: 100, nodeEdgeCount: 100, versionCount: 0 }));
  await assertFails(createProjectDoc(alice, 'alice2', 'free-over', { ...base, name: 'Free over', nodeCount: 101, nodeEdgeCount: 101, versionCount: 0 }));
  // Free: 7 named versions is fine, 8 is not.
  await assertFails(createProjectDoc(alice, 'alice2', 'free-versions', { ...base, name: 'Free versions', nodeCount: 1, nodeEdgeCount: 1, versionCount: 8 }));

  // Client can never set its own plan — flip it the way the Admin SDK (webhook handler) would,
  // via a rules-disabled admin context, then re-verify the SAME client is still rules-checked.
  await assertFails(updateDoc(doc(alice, 'users', 'alice2'), { plan: 'pro' }));
  await env.withSecurityRulesDisabled(async (adminEnv) => {
    await adminEnv.firestore().collection('users').doc('alice2').set({ plan: 'pro' }, { merge: true });
  });

  // Pro: 6000 combined is fine, 6001 is not; named versions are unlimited.
  await assertSucceeds(createProjectDoc(alice, 'alice2', 'pro-ok', { ...base, name: 'Pro ok', nodeCount: 3000, nodeEdgeCount: 6000, versionCount: 50 }));
  await assertFails(createProjectDoc(alice, 'alice2', 'pro-over', { ...base, name: 'Pro over', nodeCount: 3001, nodeEdgeCount: 6001, versionCount: 0 }));

  await env.withSecurityRulesDisabled(async (adminEnv) => {
    await adminEnv.firestore().collection('users').doc('alice2').set({ plan: 'max' }, { merge: true });
  });
  // Max: no size or version limit at all.
  await assertSucceeds(createProjectDoc(alice, 'alice2', 'max-ok', { ...base, name: 'Max ok', nodeCount: 50000, nodeEdgeCount: 90000, versionCount: 500 }));
});

test('project cap: Free is limited to 3 projects via a counter paired with every create/delete', async () => {
  const carol = env.authenticatedContext('carol').firestore();
  const mallory = env.authenticatedContext('mallory').firestore();
  const workspaceId = await bootstrapUser(carol, 'carol');
  await bootstrapUser(mallory, 'mallory');
  const project = (name) => ({ ownerUid: 'carol', workspaceId, name, serializedState: '{}', revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: Date.now(), nodeCount: 0, nodeEdgeCount: 0, versionCount: 0 });

  // A create that skips the counter is refused outright.
  await assertFails(setDoc(doc(carol, 'projects', 'no-quota'), project('No quota')));
  // Three paired creates succeed; the fourth is over the Free cap.
  for (const id of ['p1', 'p2', 'p3']) await assertSucceeds(createProjectDoc(carol, 'carol', id, project(id)));
  await assertFails(createProjectDoc(carol, 'carol', 'p4', project('p4')));
  // The counter can't be lowered without a real delete, nor bumped without a real create, nor
  // skip ahead once it exists, nor be written by anyone else.
  const quotaRef = doc(carol, 'projectQuota', 'carol');
  await assertFails(setDoc(quotaRef, { count: 2, lastProjectId: 'p1', updatedAt: serverTimestamp() }));
  await assertFails(setDoc(quotaRef, { count: 4, lastProjectId: 'p1', updatedAt: serverTimestamp() }));
  await assertFails(setDoc(quotaRef, { count: 4, lastProjectId: 'ghost', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(quotaRef));
  await assertFails(setDoc(doc(mallory, 'projectQuota', 'carol'), { count: 0, lastProjectId: 'p1', updatedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(mallory, 'projectQuota', 'carol')));
  // Delete + decrement frees a slot; the next create fits again.
  const del = writeBatch(carol);
  del.delete(doc(carol, 'projects', 'p1'));
  del.set(quotaRef, { count: 2, lastProjectId: 'p1', updatedAt: serverTimestamp() });
  await assertSucceeds(del.commit());
  await assertSucceeds(createProjectDoc(carol, 'carol', 'p5', project('p5')));
  // A plain delete without the decrement is allowed (it only costs the caller a slot).
  await assertSucceeds(deleteDoc(doc(carol, 'projects', 'p5')));
  await assertFails(createProjectDoc(carol, 'carol', 'p6', project('p6')));

  // Pre-counter accounts: the first create seeds any value >= 1 (overcounting only restricts).
  const dave = env.authenticatedContext('dave').firestore();
  const daveWs = await bootstrapUser(dave, 'dave');
  const daveProject = (name) => ({ ...project(name), ownerUid: 'dave', workspaceId: daveWs });
  await assertSucceeds(createProjectDoc(dave, 'dave', 'd1', daveProject('d1'), 3));
  await assertFails(createProjectDoc(dave, 'dave', 'd2', daveProject('d2')));

  // Pro and Max are uncapped; the counter still tracks so a downgrade is enforced.
  const erin = env.authenticatedContext('erin').firestore();
  const erinWs = await bootstrapUser(erin, 'erin', 'pro');
  for (const id of ['e1', 'e2', 'e3', 'e4', 'e5']) await assertSucceeds(createProjectDoc(erin, 'erin', id, { ...project(id), ownerUid: 'erin', workspaceId: erinWs }));
  await env.withSecurityRulesDisabled((admin) => admin.firestore().collection('users').doc('erin').set({ plan: 'free' }, { merge: true }));
  await assertFails(createProjectDoc(erin, 'erin', 'e6', { ...project('e6'), ownerUid: 'erin', workspaceId: erinWs }));
});

test('version snapshots: owner-only, written alongside the owned project, deletable after it is gone', async () => {
  const frank = env.authenticatedContext('frank').firestore();
  const grace = env.authenticatedContext('grace').firestore();
  const ws = await bootstrapUser(frank, 'frank');
  await bootstrapUser(grace, 'grace');
  const proj = { ownerUid: 'frank', workspaceId: ws, name: 'F', serializedState: '{}', revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: Date.now(), nodeCount: 0, nodeEdgeCount: 0, versionCount: 0 };
  await assertSucceeds(createProjectDoc(frank, 'frank', 'fp', proj));
  const snap = (owner) => ({ ownerUid: owner, snapshot: '{"nodes":[]}', createdAt: serverTimestamp() });
  const vref = doc(frank, 'projects', 'fp', 'versions', 'v1');
  await assertSucceeds(setDoc(vref, snap('frank')));
  await assertSucceeds(getDoc(vref));
  await assertSucceeds(getDocs(query(collection(frank, 'projects', 'fp', 'versions'), where('ownerUid', '==', 'frank'))));
  // Strangers can't read, write into someone else's project, or spoof ownership.
  await assertFails(getDoc(doc(grace, 'projects', 'fp', 'versions', 'v1')));
  await assertFails(setDoc(doc(grace, 'projects', 'fp', 'versions', 'v2'), snap('grace')));
  await assertFails(setDoc(doc(grace, 'projects', 'fp', 'versions', 'v3'), snap('frank')));
  // Shape and size are enforced; a snapshot needs an existing project.
  await assertFails(setDoc(doc(frank, 'projects', 'fp', 'versions', 'v4'), { ...snap('frank'), extra: 1 }));
  await assertFails(setDoc(doc(frank, 'projects', 'fp', 'versions', 'v5'), { ...snap('frank'), snapshot: 'x'.repeat(900001) }));
  await assertFails(setDoc(doc(frank, 'projects', 'nope', 'versions', 'v6'), snap('frank')));
  // After the project is deleted, the owner can still clean up its snapshots; others never.
  await assertSucceeds(deleteDoc(doc(frank, 'projects', 'fp')));
  await assertFails(deleteDoc(doc(grace, 'projects', 'fp', 'versions', 'v1')));
  await assertSucceeds(deleteDoc(vref));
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

test('githubInstallations: owner can read its own installation, a stranger cannot, and no client can ever write one', async () => {
  const alice = env.authenticatedContext('alice4').firestore();
  const bob = env.authenticatedContext('bob4').firestore();
  await env.withSecurityRulesDisabled(async (adminEnv) => {
    await adminEnv.firestore().collection('githubInstallations').doc('12345').set({
      uid: 'alice4', ownerType: 'User', ownerLogin: 'alice4', status: 'active', createdAt: Date.now(), updatedAt: Date.now()
    });
  });

  await assertSucceeds(getDoc(doc(alice, 'githubInstallations', '12345')));
  await assertSucceeds(getDocs(query(collection(alice, 'githubInstallations'), where('uid', '==', 'alice4'))));
  await assertFails(getDoc(doc(bob, 'githubInstallations', '12345')));
  await assertFails(getDocs(query(collection(bob, 'githubInstallations'), where('uid', '==', 'alice4'))));

  // Even the owning user cannot write their own installation record — only Cloud Functions
  // (via the Admin SDK) ever create or update these, on the install redirect.
  await assertFails(setDoc(doc(alice, 'githubInstallations', '12345'), { uid: 'alice4', status: 'active' }, { merge: true }));
  await assertFails(setDoc(doc(alice, 'githubInstallations', 'stolen'), {
    uid: 'alice4', ownerType: 'User', ownerLogin: 'alice4', status: 'active', createdAt: Date.now(), updatedAt: Date.now()
  }));
});

test('githubOAuthState is fully closed to every client', async () => {
  const alice = env.authenticatedContext('alice5').firestore();
  await env.withSecurityRulesDisabled(async (adminEnv) => {
    await adminEnv.firestore().collection('githubOAuthState').doc('nonce-1').set({ uid: 'alice5', createdAt: Date.now(), expiresAt: Date.now() + 60000 });
  });
  await assertFails(getDoc(doc(alice, 'githubOAuthState', 'nonce-1')));
  await assertFails(setDoc(doc(alice, 'githubOAuthState', 'nonce-2'), { uid: 'alice5', createdAt: Date.now(), expiresAt: Date.now() + 60000 }));
});

test('githubAnalysisUsage mirrors aiUsage: client can only read its own counter, never write it', async () => {
  const alice = env.authenticatedContext('alice6').firestore();
  const bob = env.authenticatedContext('bob6').firestore();
  await env.withSecurityRulesDisabled(async (adminEnv) => {
    await adminEnv.firestore().collection('githubAnalysisUsage').doc('alice6').set({ periodStart: 0, periodEnd: 1, count: 2 });
  });
  await assertSucceeds(getDoc(doc(alice, 'githubAnalysisUsage', 'alice6')));
  await assertFails(getDoc(doc(bob, 'githubAnalysisUsage', 'alice6')));
  await assertFails(updateDoc(doc(alice, 'githubAnalysisUsage', 'alice6'), { count: 9999 }));
});

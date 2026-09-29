/* Drives the real src/services/{project,workspace}Service.js (loaded through Vite SSR, so import.meta.env
 * works) against the Auth + Firestore emulators with the real firestore.rules. Proves the
 * client's create/duplicate/delete transactions satisfy the project-cap rules end to end.
 *
 *   npm run test:integration   (starts the emulators itself; needs Java for the Firestore one)
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PROJECT = 'demo-flowblocks';
Object.assign(process.env, {
  VITE_USE_FIREBASE_EMULATORS: 'true', VITE_FIREBASE_PROJECT_ID: PROJECT, VITE_FIREBASE_API_KEY: 'demo-key',
  VITE_FIREBASE_AUTH_DOMAIN: `${PROJECT}.firebaseapp.com`, VITE_FIREBASE_APP_ID: '1:1:web:1', VITE_FIREBASE_MEASUREMENT_ID: ''
});
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';

let server, env, auth, svc, workspace, signInAnonymously, signOut;

before(async () => {
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules: readFileSync(path.join(root, 'firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  server = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false } });
  ({ auth } = await server.ssrLoadModule('/src/firebase/config.js'));
  svc = await server.ssrLoadModule('/src/services/projectService.js');
  workspace = await server.ssrLoadModule('/src/services/workspaceService.js');
  ({ signInAnonymously, signOut } = await server.ssrLoadModule('firebase/auth'));
});
after(async () => { await auth?.app && signOut?.(auth).catch(() => {}); await server?.close(); await env?.cleanup(); });

async function freshUser(plan = 'free') {
  await signOut(auth).catch(() => {});
  const { user } = await signInAnonymously(auth);
  const profile = await workspace.ensurePersonalWorkspace(user);
  if (plan !== 'free') await env.withSecurityRulesDisabled((a) => a.firestore().collection('users').doc(user.uid).set({ plan }, { merge: true }));
  return { uid: user.uid, ws: profile.personalWorkspaceId };
}
const isLimit = (err) => err?.name === 'ProjectLimitError';
/** Admin-SDK read (rules bypassed). withSecurityRulesDisabled doesn't return the callback's value. */
async function admin(fn) { let out; await env.withSecurityRulesDisabled(async (a) => { out = await fn(a.firestore()); }); return out; }

test('Free: create, duplicate and import share one server-enforced cap of 3', async () => {
  const { uid, ws } = await freshUser();
  const a = await svc.createProject(uid, ws, 'A');
  assert.equal(a.pending, false, 'created in the cloud, not left pending');
  await svc.duplicateProject(a, uid, ws);
  const imported = await svc.createProject(uid, ws, 'Imported', { name: 'Imported', graph: { project: {}, nodes: [], edges: [] }, versions: [] });
  await assert.rejects(svc.createProject(uid, ws, 'Fourth'), isLimit);
  await assert.rejects(svc.duplicateProject(a, uid, ws), isLimit);
  // Deleting frees the slot through the paired decrement.
  const del = await svc.deleteProject(imported);
  assert.equal(del.status, 'deleted');
  await svc.createProject(uid, ws, 'Replacement');
  await assert.rejects(svc.createProject(uid, ws, 'Over again'), isLimit);
});

test('pre-counter accounts are seeded from their real project count', async () => {
  const { uid, ws } = await freshUser();
  await env.withSecurityRulesDisabled(async (a) => {
    for (const id of ['old1', 'old2', 'old3']) await a.firestore().collection('projects').doc(`${uid}_${id}`).set({
      ownerUid: uid, workspaceId: ws, name: id, serializedState: '{}', revision: 0, createdAt: new Date(), updatedAt: new Date(), updatedAtMs: Date.now(), nodeCount: 0, nodeEdgeCount: 0, versionCount: 0
    });
  });
  await assert.rejects(svc.createProject(uid, ws, 'Fourth'), isLimit);
});

test('Pro is uncapped', async () => {
  const { uid, ws } = await freshUser('pro');
  for (let i = 0; i < 5; i++) await svc.createProject(uid, ws, `P${i}`);
  const list = await svc.listProjects(uid, ws);
  assert.equal(list.length, 5);
});

test('watchProfile: a server-side plan change reaches an open session without reload', async () => {
  const { uid } = await freshUser();
  const seen = [];
  let resolvePro;
  const gotPro = new Promise((r) => { resolvePro = r; });
  const stop = workspace.watchProfile(uid, (p) => { seen.push(p.plan); if (p.plan === 'pro') resolvePro(); });
  // Webhook-style write through the Admin SDK (rules bypassed), exactly like functions/webhooks.js.
  await env.withSecurityRulesDisabled((a) => a.firestore().collection('users').doc(uid).set({ plan: 'pro', planStatus: 'active' }, { merge: true }));
  await Promise.race([gotPro, new Promise((_, rej) => setTimeout(() => rej(new Error(`no live update; saw ${seen}`)), 8000))]);
  stop();
  assert.equal(seen[0], 'free');
  assert.equal(seen.at(-1), 'pro');
});

test('conflict: a stale device is refused and flagged; "keep this device" rebases onto the cloud revision', async () => {
  const { uid, ws } = await freshUser('pro');
  const created = await svc.createProject(uid, ws, 'Shared');
  const base = JSON.parse(created.serializedState);
  const withName = (name) => ({ ...base, name, graph: { ...base.graph, project: { ...base.graph.project, name } } });
  // Device B saves first (revision 0 -> 1).
  const b = await svc.saveProjectRecord(created, withName('B edit'));
  assert.equal(b.status, 'saved');
  assert.equal(b.project.revision, 1);
  // Device A still thinks it's on revision 0: refused, never overwrites B.
  const a = await svc.saveProjectRecord(created, withName('A edit'));
  assert.equal(a.status, 'conflict');
  const cloud = await svc.getCloudProject(created.id, uid);
  assert.equal(cloud.revision, 1);
  assert.equal(JSON.parse(cloud.serializedState).name, 'B edit');
  // Reopening on device A surfaces the conflict instead of silently picking a side.
  assert.equal((await svc.getProject(created.id, uid)).conflict, true);
  // Keep this device: rebase onto the cloud revision the user reviewed.
  const kept = await svc.saveProjectRecord({ ...a.project, revision: cloud.revision }, withName('A edit'));
  assert.equal(kept.status, 'saved');
  assert.equal(kept.project.revision, 2);
  assert.equal(JSON.parse((await svc.getCloudProject(created.id, uid)).serializedState).name, 'A edit');
  // A project deleted in the cloud reads as null (the sheet offers "save as new").
  await env.withSecurityRulesDisabled((adm) => adm.firestore().collection('projects').doc(created.id).delete());
  assert.equal(await svc.getCloudProject(created.id, uid), null);
});

test('version snapshots live in their own documents and round-trip through save/load/rename/duplicate/delete', async () => {
  const { uid, ws } = await freshUser('pro');
  const cloudDoc = (id) => admin(async (db) => (await db.collection('projects').doc(id).get()).data());
  const versionIds = (id) => admin(async (db) => (await db.collection('projects').doc(id).collection('versions').get()).docs.map((d) => d.id).sort());
  // A big graph + 10 snapshots: over 1 MB inline, which the old 850 KB document guard refused.
  const nodes = Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, mermaidId: `n${i}`, label: `Service ${i} ${'x'.repeat(300)}`, shape: 'rect', x: i * 10, y: 0, parent: null, tags: [] }));
  const graph = { project: { name: 'Big' }, board: { direction: 'LR' }, nodes, edges: [], groups: [], modules: [], notes: [], metadata: { schema: 2 } };
  const versions = Array.from({ length: 10 }, (_, i) => ({ id: `v${i}`, name: `V1.${i}`, auto: i > 2, timestamp: i, snapshot: { ...graph, nodes: nodes.slice(0, 300 - i) } }));
  const record = { name: 'Big', graph, versions, headVersionId: 'v2', viewports: {} };
  assert.ok(JSON.stringify(record).length > 1_000_000, 'fixture really is past the old inline ceiling');

  const created = await svc.createProject(uid, ws, 'Big', record);
  assert.equal(created.pending, false, 'saved to the cloud');
  const stored = await cloudDoc(created.id);
  assert.ok(stored.serializedState.length < 200_000, `project doc holds metadata only (${stored.serializedState.length} bytes)`);
  assert.deepEqual(await versionIds(created.id), versions.map((v) => v.id).sort());

  // Loading hydrates every snapshot back inline, identical to what was saved.
  const opened = await svc.getProject(created.id, uid);
  const openedRecord = JSON.parse(opened.serializedState);
  assert.equal(openedRecord.versions.length, 10);
  assert.equal(openedRecord.versions[9].snapshot.nodes.length, 291);

  // Pruning a version deletes its document in the same commit; a new one is added.
  openedRecord.versions = openedRecord.versions.filter((v) => v.id !== 'v5').concat({ id: 'v10', name: 'V2.0', timestamp: 10, snapshot: graph });
  const saved = await svc.saveProjectRecord(opened, openedRecord);
  assert.equal(saved.status, 'saved');
  assert.deepEqual(await versionIds(created.id), ['v0', 'v1', 'v10', 'v2', 'v3', 'v4', 'v6', 'v7', 'v8', 'v9']);

  // Rename from the dashboard list (metadata-only record) keeps every snapshot.
  const listed = (await svc.listProjects(uid, ws)).find((p) => p.id === created.id);
  const renamed = await svc.renameProject(listed, 'Big renamed');
  assert.equal(renamed.status, 'saved');
  assert.equal((await versionIds(created.id)).length, 10);

  // Duplicating from the list copies the snapshots into the new project.
  const copy = await svc.duplicateProject((await svc.listProjects(uid, ws)).find((p) => p.id === created.id), uid, ws);
  assert.equal((await versionIds(copy.id)).length, 10);
  assert.equal(JSON.parse((await svc.getProject(copy.id, uid)).serializedState).versions[0].snapshot.nodes.length, 300);

  // Deleting a project removes its snapshot documents.
  const fresh = await svc.getProject(copy.id, uid);
  assert.equal((await svc.deleteProject(fresh)).status, 'deleted');
  assert.deepEqual(await versionIds(copy.id), []);
});

test('legacy projects with inline snapshots load as-is and migrate on their next save', async () => {
  const { uid, ws } = await freshUser('pro');
  const id = `${uid}_legacy`;
  const inline = { name: 'Old', graph: { project: { name: 'Old' }, nodes: [{ id: 'a', label: 'A' }], edges: [] }, versions: [{ id: 'old1', name: 'V1.0', snapshot: { nodes: [{ id: 'a', label: 'then' }], edges: [] } }] };
  await env.withSecurityRulesDisabled((a) => a.firestore().collection('projects').doc(id).set({
    ownerUid: uid, workspaceId: ws, name: 'Old', serializedState: JSON.stringify(inline), revision: 3, createdAt: new Date(), updatedAt: new Date(), updatedAtMs: Date.now(), nodeCount: 1, nodeEdgeCount: 1, versionCount: 1
  }));
  const opened = await svc.getProject(id, uid);
  assert.equal(JSON.parse(opened.serializedState).versions[0].snapshot.nodes[0].label, 'then', 'inline snapshot still loads');
  const saved = await svc.saveProjectRecord(opened, JSON.parse(opened.serializedState));
  assert.equal(saved.status, 'saved');
  const docState = await admin(async (db) => JSON.parse((await db.collection('projects').doc(id).get()).data().serializedState));
  assert.equal(docState.versions[0].snapshot, undefined, 'moved out of the project document');
  assert.equal(docState.versions[0].snapshotStored, true);
  const reopened = JSON.parse((await svc.getProject(id, uid)).serializedState);
  assert.equal(reopened.versions[0].snapshot.nodes[0].label, 'then', 'and hydrates back');
});

test('a Pro-limit project (6,000 blocks + connections, ~1.25 MB) saves, loads and renames through the gzip codec', async () => {
  const { uid, ws } = await freshUser('pro');
  const { generateStress } = await server.ssrLoadModule('/src/core/graph/index.js');
  const graph = generateStress('branch', 3000, { varied: true });
  graph.project = { name: 'Pro limit' };
  const record = { name: 'Pro limit', graph, versions: [], headVersionId: null, viewports: {} };
  assert.equal(graph.nodes.length + graph.edges.length, 6000);
  assert.ok(JSON.stringify(record).length > 1_000_000, 'past the old plain-JSON ceiling');

  const created = await svc.createProject(uid, ws, 'Pro limit', record);
  assert.equal(created.pending, false, 'saved to the cloud (used to throw "exceeds the current cloud document size")');
  const raw = await admin(async (db) => (await db.collection('projects').doc(created.id).get()).data());
  assert.ok(raw.serializedState.startsWith('gz1:'), 'stored compressed');
  assert.ok(raw.serializedState.length < 300_000, `stored size ${raw.serializedState.length}`);
  assert.equal(raw.nodeEdgeCount, 6000);

  const opened = await svc.getProject(created.id, uid);
  assert.equal(JSON.parse(opened.serializedState).graph.nodes.length, 3000, 'decoded transparently');
  const listed = (await svc.listProjects(uid, ws)).find((p) => p.id === created.id);
  assert.equal(JSON.parse(listed.serializedState).graph.edges.length, 3000, 'dashboard list decodes too');

  const edited = JSON.parse(opened.serializedState);
  edited.graph.nodes[0].label = 'Edited at the limit';
  const saved = await svc.saveProjectRecord(opened, edited);
  assert.equal(saved.status, 'saved');
  const renamed = await svc.renameProject((await svc.listProjects(uid, ws)).find((p) => p.id === created.id), 'Pro limit renamed');
  assert.equal(renamed.status, 'saved');
  const finalProject = await svc.getProject(created.id, uid);
  const final = JSON.parse(finalProject.serializedState);
  assert.equal(final.graph.nodes[0].label, 'Edited at the limit');
  assert.equal(final.graph.project.name, 'Pro limit renamed');

  // A named version of the whole Pro-limit graph (its snapshot doc is encoded too).
  final.versions = [{ id: 'v_limit', name: 'V1.0', auto: false, timestamp: Date.now(), snapshot: structuredClone(final.graph) }];
  assert.equal((await svc.saveProjectRecord(finalProject, final)).status, 'saved');
  const snap = await admin(async (db) => (await db.collection('projects').doc(created.id).collection('versions').doc('v_limit').get()).data());
  assert.ok(snap.snapshot.startsWith('gz1:') && snap.snapshot.length < 900_000, 'snapshot stored compressed under the doc cap');
  const withVersion = JSON.parse((await svc.getProject(created.id, uid)).serializedState);
  assert.equal(withVersion.versions[0].snapshot.nodes.length, 3000, 'snapshot hydrates back decoded');
});

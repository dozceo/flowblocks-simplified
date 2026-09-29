import { collection, doc, getCountFromServer, getDocFromServer, getDocs, query, runTransaction, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase/config.js';
import { cacheAll, cacheDelete, cacheGet, cachePut } from './localProjectCache.js';
import { createProjectRecord, projectCounts, renameProjectRecord } from './projectState.js';
import { entitlementsFor } from '../features/entitlements.js';
import { MAX_VERSION_SNAPSHOT_BYTES, byteLength, hydrateVersionSnapshots, needsHydration, planVersionStorage, storedVersionIds } from './versionStorage.js';
import { decodeState, encodeState } from './stateCodec.js';

const MAX_SERIALIZED_BYTES = 850_000;

export class ProjectConflictError extends Error {
  constructor() { super('A newer cloud version exists. Your edits are still saved locally. Reload or export your local copy before resolving this conflict.'); this.name = 'ProjectConflictError'; }
}

/** Thrown when the owner's plan has no free project slot. Firestore rules enforce the same cap
 * (projectQuota/{uid}), so this only turns a permission-denied into an upgrade prompt. */
export class ProjectLimitError extends Error {
  constructor(limit) { super(`Your plan includes ${limit} projects. Delete one or upgrade to create more.`); this.name = 'ProjectLimitError'; this.limit = limit; }
}

/** Number of projects the owner already has in the cloud — seeds a missing quota counter for
 * accounts created before the counter existed. Not a transactional read (the web SDK can't query
 * inside a transaction); an overcount only restricts the caller. */
async function existingProjectCount(uid) {
  try { return (await getCountFromServer(query(collection(db, 'projects'), where('workspaceId', '==', `personal_${uid}`)))).data().count; }
  catch { return 0; }
}

/** Reserves a project slot inside the create transaction. Rules require projectQuota/{uid} to go
 * up in the same commit as the project doc, and refuse it past the Free cap. */
async function reserveProjectSlot(tx, uid, projectId) {
  const quotaRef = doc(db, 'projectQuota', uid);
  const [quota, user] = await Promise.all([tx.get(quotaRef), tx.get(doc(db, 'users', uid))]);
  const stored = quota.exists() ? quota.data().count : 0;
  const count = stored > 0 ? stored : await existingProjectCount(uid);
  const limit = entitlementsFor(user.data()?.plan).projectLimit;
  if (limit != null && count >= limit) throw new ProjectLimitError(limit);
  return () => tx.set(quotaRef, { count: count + 1, lastProjectId: projectId, updatedAt: serverTimestamp() });
}

/** Frees the slot in the delete transaction (rules only allow -1 paired with a real delete). */
async function releaseProjectSlot(tx, uid, projectId) {
  const quotaRef = doc(db, 'projectQuota', uid);
  const quota = await tx.get(quotaRef);
  const count = quota.exists() ? quota.data().count : 0;
  return () => { if (count > 0) tx.set(quotaRef, { count: count - 1, lastProjectId: projectId, updatedAt: serverTimestamp() }); };
}

/** The full client-side record JSON (snapshots inline) — what the local cache and the editor use. */
function serialize(record) {
  const clean = structuredClone(record);
  delete clean._skipVersionBlobs;
  return JSON.stringify(clean);
}

/** What the cloud project document stores — version snapshots stripped out (versionStorage.js),
 * then gzip-encoded when large (stateCodec.js) — plus the snapshot documents to write/delete, given
 * the snapshot ids this project already has in the cloud. `json` is the unencoded cloud state. */
async function planCloudWrite(record, alreadyStored) {
  const clean = structuredClone(record);
  delete clean._skipVersionBlobs;
  const plan = planVersionStorage(clean, alreadyStored);
  const json = JSON.stringify(plan.cloudRecord);
  const serializedState = await encodeState(json);
  if (byteLength(serializedState) > MAX_SERIALIZED_BYTES) {
    throw new Error('This project exceeds the current cloud document size. Your local copy remains available; export JSON before making more changes.');
  }
  // Snapshot documents use the same encoding, so a version of a Pro-limit graph fits too.
  const uploads = await Promise.all(plan.uploads.map(async (u) => {
    const snapshot = await encodeState(u.snapshot);
    if (byteLength(snapshot) > MAX_VERSION_SNAPSHOT_BYTES) throw new Error(`Version “${u.name || u.id}” is too large to store in the cloud. Your local copy remains available; export JSON to keep it.`);
    return { id: u.id, snapshot };
  }));
  return { ...plan, uploads, json, serializedState };
}

const versionRef = (projectId, versionId) => doc(db, 'projects', projectId, 'versions', versionId);

/** Applies a planCloudWrite inside the same transaction as the project document write. */
function writeVersionDocs(tx, projectId, uid, plan) {
  for (const u of plan.uploads) tx.set(versionRef(projectId, u.id), { ownerUid: uid, snapshot: u.snapshot, createdAt: serverTimestamp() });
  for (const id of plan.removed) tx.delete(versionRef(projectId, id));
}

async function fetchVersionSnapshots(projectId, uid) {
  const snaps = await getDocs(query(collection(db, 'projects', projectId, 'versions'), where('ownerUid', '==', uid)));
  return new Map(await Promise.all(snaps.docs.map(async (d) => [d.id, await decodeState(d.data().snapshot)])));
}

/** Loads stored version snapshots back into a cloud project's record. On failure the project is
 * returned metadata-only; saving it still keeps every stored snapshot (see planVersionStorage). */
async function hydrate(project) {
  let record;
  try { record = JSON.parse(project.serializedState); } catch { return project; }
  if (!needsHydration(record)) return project;
  try {
    const full = hydrateVersionSnapshots(record, await fetchVersionSnapshots(project.id, project.ownerUid));
    return { ...project, serializedState: JSON.stringify(full) };
  } catch { return project; }
}

function normalize(id, data) {
  return { id, ...data, revision: data.revision || 0, pending: false, pendingCreate: false, pendingDelete: false, updatedAtMs: data.updatedAtMs || data.updatedAt?.toMillis?.() || Date.now() };
}

/** A cloud project document as the rest of the app sees it: normalized, serializedState as plain
 * JSON. An undecodable state is passed through (the editor then reports it as unreadable). */
async function fromCloud(id, data) {
  const project = normalize(id, data);
  try { return { ...project, serializedState: await decodeState(project.serializedState) }; }
  catch { return project; }
}

function isNetworkError(error) {
  return ['unavailable', 'deadline-exceeded', 'failed-precondition'].includes(error?.code);
}

export async function listProjects(uid, workspaceId) {
  const local = (await cacheAll(uid)).filter((p) => p.workspaceId === workspaceId);
  let remote = [];
  let online = true;
  try {
    const snapshots = await getDocs(query(collection(db, 'projects'), where('workspaceId', '==', workspaceId)));
    remote = await Promise.all(snapshots.docs.map((snapshot) => fromCloud(snapshot.id, snapshot.data())));
  } catch (error) {
    if (!isNetworkError(error)) throw error;
    online = false;
    if (!local.length) throw error;
  }
  const byId = new Map(remote.map((p) => [p.id, p]));
  for (const project of local) {
    if (!online || project.pending || project.pendingCreate || project.pendingDelete) byId.set(project.id, project);
  }
  return [...byId.values()].filter((p) => !p.pendingDelete).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export async function getProject(id, uid) {
  const cached = await cacheGet(id);
  if (cached && cached.ownerUid !== uid) throw new Error('Project access denied.');
  let remote = null;
  let online = true;
  try {
    const snapshot = await getDocFromServer(doc(db, 'projects', id));
    if (snapshot.exists()) {
      remote = await fromCloud(snapshot.id, snapshot.data());
      if (remote.ownerUid !== uid) throw new Error('Project access denied.');
    }
  } catch (error) { if (!cached || !isNetworkError(error)) throw error; online = false; }
  if (remote && !(cached?.pending || cached?.pendingCreate)) remote = await hydrate(remote);
  if (cached?.pending || cached?.pendingCreate) {
    if (remote && remote.revision !== cached.revision) return { ...cached, conflict: true };
    return cached;
  }
  if (remote) { await cachePut(remote); return remote; }
  if (cached && !online) return cached;
  throw new Error('Project not found.');
}

/** The cloud copy as it is right now (bypasses the local cache) — for conflict review. `null`
 * when the project no longer exists in the cloud (deleted from another device). */
export async function getCloudProject(id, uid) {
  const snapshot = await getDocFromServer(doc(db, 'projects', id));
  if (!snapshot.exists()) return null;
  const remote = await fromCloud(snapshot.id, snapshot.data());
  if (remote.ownerUid !== uid) throw new Error('Project access denied.');
  return hydrate(remote);
}

export async function createProject(uid, workspaceId, name = 'Untitled system', sourceRecord = null) {
  name = String(name).trim().slice(0, 160) || 'Untitled system';
  const ref = doc(collection(db, 'projects'));
  const record = sourceRecord ? structuredClone(sourceRecord) : createProjectRecord(ref.id, name);
  record.id = ref.id; record.name = name; record.graph.project.id = ref.id; record.graph.project.name = name;
  record.graph.project.createdAt = Date.now(); record.graph.project.updatedAt = Date.now();
  record.updatedAt = record.graph.project.updatedAt;
  for (const version of record.versions || []) if (version.snapshot?.project) version.snapshot.project.id = ref.id;
  const serializedState = serialize(record);
  const plan = await planCloudWrite(record, new Set()); // size errors surface before anything is cached
  const now = Date.now();
  const local = { id: ref.id, ownerUid: uid, workspaceId, name, serializedState, revision: 0, updatedAtMs: now, pending: true, pendingCreate: true };
  await cachePut(local);
  try {
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(ref);
      if (existing.exists()) throw new ProjectConflictError();
      const commitSlot = await reserveProjectSlot(tx, uid, ref.id);
      tx.set(ref, { ownerUid: uid, workspaceId, name, serializedState: plan.serializedState, revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: now, ...projectCounts(record) });
      writeVersionDocs(tx, ref.id, uid, plan);
      commitSlot();
    });
    const saved = { ...local, pending: false, pendingCreate: false };
    await cachePut(saved);
    return saved;
  } catch (error) {
    if (!isNetworkError(error)) { await cacheDelete(ref.id); throw error; }
    return local;
  }
}

export async function saveProjectRecord(project, record) {
  const serializedState = serialize(record);
  const name = record.graph?.project?.name || record.name || project.name;
  const now = Date.now();
  const pending = { ...project, name, serializedState, updatedAtMs: now, pending: true };
  await cachePut(pending);
  if (pending.pendingCreate) return syncPendingProject(pending);
  const ref = doc(db, 'projects', project.id);
  try {
    const nextRevision = await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists() || snapshot.data().ownerUid !== project.ownerUid) throw new ProjectConflictError();
      const cloudJson = await decodeState(snapshot.data().serializedState);
      const plan = await planCloudWrite(record, storedVersionIds(cloudJson));
      if (snapshot.data().revision !== project.revision) {
        // Our own earlier write that we never heard back about: same content, not a conflict.
        if (cloudJson === plan.json) return snapshot.data().revision;
        throw new ProjectConflictError();
      }
      tx.update(ref, { name, serializedState: plan.serializedState, revision: project.revision + 1, updatedAt: serverTimestamp(), updatedAtMs: now, ...projectCounts(record) });
      writeVersionDocs(tx, project.id, project.ownerUid, plan);
      return project.revision + 1;
    });
    const saved = { ...pending, revision: nextRevision, pending: false, pendingCreate: false };
    await cachePut(saved);
    return { project: saved, status: 'saved' };
  } catch (error) {
    if (error instanceof ProjectConflictError) return { project: pending, status: 'conflict', error };
    if (!isNetworkError(error)) return { project: pending, status: 'error', error };
    return { project: pending, status: 'local', error };
  }
}

export async function syncPendingProject(project) {
  if (project.pendingDelete) return deleteProject(project);
  if (!project.pending) return { project, status: 'saved' };
  if (!project.pendingCreate) return saveProjectRecord(project, JSON.parse(project.serializedState));
  const ref = doc(db, 'projects', project.id);
  try {
    await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref);
      if (snapshot.exists()) throw new ProjectConflictError();
      const commitSlot = await reserveProjectSlot(tx, project.ownerUid, project.id);
      commitSlot();
      const record = JSON.parse(project.serializedState);
      const plan = await planCloudWrite(record, new Set());
      tx.set(ref, { ownerUid: project.ownerUid, workspaceId: project.workspaceId, name: project.name,
        serializedState: plan.serializedState, revision: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedAtMs: project.updatedAtMs,
        ...projectCounts(record) });
      writeVersionDocs(tx, project.id, project.ownerUid, plan);
    });
    const saved = { ...project, pending: false, pendingCreate: false };
    await cachePut(saved);
    return { project: saved, status: 'saved' };
  } catch (error) {
    return { project, status: error instanceof ProjectConflictError ? 'conflict' : isNetworkError(error) ? 'local' : 'error', error };
  }
}

export async function renameProject(project, name) {
  const record = renameProjectRecord(JSON.parse(project.serializedState), String(name).trim().slice(0, 160));
  return saveProjectRecord(project, record);
}

export async function duplicateProject(project, uid, workspaceId) {
  const source = JSON.parse((await hydrate(project)).serializedState);
  return createProject(uid, workspaceId, `${project.name} copy`, source);
}

export async function deleteProject(project) {
  const pending = { ...project, pendingDelete: true };
  await cachePut(pending);
  try {
    await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(doc(db, 'projects', project.id));
      if (!snapshot.exists()) return;
      if (snapshot.data().revision !== project.revision) throw new ProjectConflictError();
      const commitRelease = await releaseProjectSlot(tx, project.ownerUid, project.id);
      tx.delete(doc(db, 'projects', project.id));
      commitRelease();
    });
    await cacheDelete(project.id);
    await deleteVersionDocs(project.id, project.ownerUid);
    return { status: 'deleted' };
  } catch (error) {
    return { status: error instanceof ProjectConflictError ? 'conflict' : isNetworkError(error) ? 'local' : 'error', error };
  }
}

/** Best-effort cleanup of a deleted project's snapshot documents. Rules let the owner delete them
 * by ownerUid even after the project document is gone, so a failure here is harmless. */
async function deleteVersionDocs(projectId, uid) {
  try {
    const snaps = await getDocs(query(collection(db, 'projects', projectId, 'versions'), where('ownerUid', '==', uid)));
    for (let i = 0; i < snaps.docs.length; i += 400) {
      const batch = writeBatch(db);
      for (const d of snaps.docs.slice(i, i + 400)) batch.delete(d.ref);
      await batch.commit();
    }
  } catch { /* orphaned snapshots are owner-only readable */ }
}

export async function syncPendingProjects(uid) {
  const pending = (await cacheAll(uid)).filter((p) => p.pending || p.pendingCreate || p.pendingDelete);
  return Promise.all(pending.map(syncPendingProject));
}

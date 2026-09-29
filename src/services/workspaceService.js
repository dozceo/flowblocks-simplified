import { doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase/config.js';

export const personalWorkspaceId = (uid) => `personal_${uid}`;

export async function ensurePersonalWorkspace(user) {
  if (!db || !user) throw new Error('Firebase is not configured.');
  const workspaceId = personalWorkspaceId(user.uid);
  const userRef = doc(db, 'users', user.uid);
  const workspaceRef = doc(db, 'workspaces', workspaceId);
  const memberRef = doc(db, 'workspaces', workspaceId, 'members', user.uid);
  return runTransaction(db, async (tx) => {
    const [profileSnap, workspaceSnap, memberSnap] = await Promise.all([
      tx.get(userRef), tx.get(workspaceRef), tx.get(memberRef)
    ]);
    if (!workspaceSnap.exists()) tx.set(workspaceRef, {
      ownerUid: user.uid, name: 'Personal workspace', kind: 'personal', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    if (!memberSnap.exists()) tx.set(memberRef, {
      uid: user.uid, role: 'owner', createdAt: serverTimestamp()
    });
    if (!profileSnap.exists()) tx.set(userRef, {
      uid: user.uid, email: user.email || '', displayName: user.displayName || '',
      personalWorkspaceId: workspaceId, plan: 'free', createdAt: serverTimestamp(), updatedAt: serverTimestamp()
    });
    return profileSnap.exists() ? profileSnap.data() : {
      uid: user.uid, email: user.email || '', displayName: user.displayName || '',
      personalWorkspaceId: workspaceId, plan: 'free'
    };
  });
}

/** Live users/{uid} profile. Plan changes are written server-side (webhooks, admin grants), so an
 * open dashboard/editor must hear about them without a reload. Errors (e.g. signed out mid-flight)
 * are ignored — the last known profile stays in place. */
export function watchProfile(uid, cb) {
  if (!db) return () => {};
  return onSnapshot(doc(db, 'users', uid), (snap) => { if (snap.exists()) cb(snap.data()); }, () => {});
}

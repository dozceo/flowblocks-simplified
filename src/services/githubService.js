import { httpsCallable } from 'firebase/functions';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, functions } from '../firebase/config.js';

function call(name, data) {
  if (!functions) return Promise.reject(new Error('GitHub is unavailable right now.'));
  return httpsCallable(functions, name)(data).then((res) => res.data);
}

export const createInstallState = () => call('githubCreateInstallState');

export const listRepositories = (installationId) => call('githubListRepositories', { installationId });

export const listBranches = (installationId, owner, repo) => call('githubListBranches', { installationId, owner, repo });

export const analyzeRepository = ({ installationId, owner, repo, branch }) =>
  call('githubAnalyzeRepository', { installationId, owner, repo, branch });

export const disconnectInstallation = (installationId) => call('githubDisconnect', { installationId });

/** Direct Firestore watch, not a proxied callable — mirrors watchSubscription/watchInvoices in
 * billingService.js. Rules only allow a `where('uid','==',uid)` query, never an unfiltered list. */
export function watchInstallations(uid, cb) {
  if (!db) return () => {};
  const q = query(collection(db, 'githubInstallations'), where('uid', '==', uid));
  return onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
}

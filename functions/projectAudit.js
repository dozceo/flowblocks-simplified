/**
 * Pure checks behind the project-integrity triggers (projectIntegrity.js). Kept free of Firebase so
 * they're unit-tested directly (projectAudit.test.mjs).
 *
 * Firestore rules can't parse `serializedState` or count documents, so two things are only
 * checkable server-side after the fact:
 *   1. the plain-integer counts a client reports (nodeCount/nodeEdgeCount/versionCount), which the
 *      rules use for plan limits, and
 *   2. snapshot documents under projects/{id}/versions that the project doesn't reference.
 */
import { FREE_LIMITS, PLAN_DEFS } from './plans.js';
import { decodeStateSync } from './stateCodec.js';

const parseState = (stored) => JSON.parse(decodeStateSync(stored)); // plain JSON or gz1:

/** The counts the client should have reported, computed from the stored state. */
export function actualCounts(serializedState) {
  let record;
  try { record = parseState(serializedState); } catch { return null; }
  const nodes = record?.graph?.nodes || [];
  const edges = record?.graph?.edges || [];
  const versions = Array.isArray(record?.versions) ? record.versions : [];
  return { nodeCount: nodes.length, nodeEdgeCount: nodes.length + edges.length, versionCount: versions.filter((v) => v && !v.auto).length };
}

/** Returns null when the project document is consistent, else a description for integrityFlags. */
export function auditProject(data, plan = 'free') {
  if (!data || typeof data.serializedState !== 'string') return null;
  const actual = actualCounts(data.serializedState);
  if (!actual) return { reason: 'unparseable', plan };
  const reported = { nodeCount: data.nodeCount, nodeEdgeCount: data.nodeEdgeCount, versionCount: data.versionCount };
  const mismatched = Object.keys(actual).filter((k) => reported[k] !== actual[k]);
  const over = [];
  if (plan === 'pro' && PLAN_DEFS.pro.nodeEdgeLimit != null && actual.nodeEdgeCount > PLAN_DEFS.pro.nodeEdgeLimit) over.push('nodeEdgeCount');
  if (plan !== 'pro' && plan !== 'max') {
    if (actual.nodeCount > FREE_LIMITS.nodeLimit) over.push('nodeCount');
    if (actual.versionCount > FREE_LIMITS.versionLimit) over.push('versionCount');
  }
  if (!mismatched.length && !over.length) return null;
  return { reason: mismatched.length ? 'counts-mismatch' : 'over-limit', plan, reported, actual, mismatched, over };
}

/** Snapshot ids the project references as stored (so their documents must be kept). */
export function referencedSnapshotIds(serializedState) {
  try {
    const versions = parseState(serializedState)?.versions;
    return new Set(Array.isArray(versions) ? versions.filter((v) => v && v.snapshotStored).map((v) => v.id) : []);
  } catch { return null; } // unknown: never delete on a parse failure
}

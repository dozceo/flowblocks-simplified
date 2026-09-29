/**
 * Server-side integrity for project documents — the checks Firestore rules can't express.
 *
 * - projectAuditTrigger: on every project write, recompute the counts the rules trusted and record
 *   any mismatch or over-limit state in integrityFlags/{projectId} for the admin to review. It
 *   flags; it never rewrites or reverts customer data. On delete, it removes the project's
 *   snapshot documents (the client does this too, best-effort).
 * - versionSnapshotGc: a snapshot document the project doesn't reference is garbage — a real one
 *   is written in the same transaction as the project document that references it, so by the time
 *   this trigger runs the reference exists. Unreferenced ones (a crashed client, or a hostile one
 *   bloating storage) are deleted.
 */
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { auditProject, referencedSnapshotIds } from './projectAudit.js';

// Gen2 Firestore triggers must live in the same region as the Firestore database itself
// (asia-south1 for this project, confirmed via `gcloud firestore databases list`), regardless of
// where other (callable/HTTP) functions run — a region mismatch here fails deployment outright.
const REGION = 'asia-south1';

export const projectAuditTrigger = onDocumentWritten({ document: 'projects/{projectId}', region: REGION }, async (event) => {
  const db = getFirestore();
  const { projectId } = event.params;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const flagRef = db.collection('integrityFlags').doc(projectId);

  if (!after) {
    const uid = before?.ownerUid;
    const snaps = await db.collection('projects').doc(projectId).collection('versions').get();
    if (snaps.size) {
      const writer = db.bulkWriter();
      snaps.docs.forEach((d) => writer.delete(d.ref));
      await writer.close();
      logger.info('project deleted: removed snapshot documents', { projectId, uid, count: snaps.size });
    }
    await flagRef.delete().catch(() => {});
    return;
  }

  const plan = (await db.collection('users').doc(after.ownerUid).get()).data()?.plan || 'free';
  const finding = auditProject(after, plan);
  if (finding) {
    await flagRef.set({ ...finding, projectId, ownerUid: after.ownerUid, revision: after.revision ?? null, flaggedAt: FieldValue.serverTimestamp() });
    logger.warn('project integrity flag', { projectId, ownerUid: after.ownerUid, reason: finding.reason, mismatched: finding.mismatched, over: finding.over });
  } else if (before && (await flagRef.get()).exists) {
    await flagRef.delete();
  }
});

export const versionSnapshotGc = onDocumentCreated({ document: 'projects/{projectId}/versions/{versionId}', region: REGION }, async (event) => {
  const db = getFirestore();
  const { projectId, versionId } = event.params;
  const project = await db.collection('projects').doc(projectId).get();
  if (!project.exists) { await event.data?.ref.delete(); return; }
  const referenced = referencedSnapshotIds(project.data().serializedState);
  if (referenced && !referenced.has(versionId)) {
    await event.data?.ref.delete();
    logger.warn('deleted unreferenced version snapshot', { projectId, versionId, ownerUid: project.data().ownerUid });
  }
});

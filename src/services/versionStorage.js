/* Version snapshots live outside the project document.
 *
 * A version snapshot is a full GraphIR copy, and every AI apply, import and restore adds an
 * automatic one (up to 25, plus the named ones). Inline, a few hundred blocks exhaust Firestore's
 * 1 MB document limit within a handful of snapshots. The cloud project document therefore keeps
 * only version metadata (`snapshotStored: true`), and each snapshot is its own document at
 * projects/{projectId}/versions/{versionId}. The in-memory record, the local cache and exports keep
 * snapshots inline, so the editor store never sees the split.
 *
 * Legacy records with inline snapshots keep loading unchanged; their next save moves the
 * snapshots out (lazy, per project). Pure: no Firebase, no DOM. */

export const MAX_VERSION_SNAPSHOT_BYTES = 900_000;

const byteLength = (s) => new TextEncoder().encode(s).length;

/** Ids whose snapshot documents exist, according to a cloud `serializedState`. */
export function storedVersionIds(serializedState) {
  if (!serializedState) return new Set();
  try {
    const versions = JSON.parse(serializedState).versions || [];
    return new Set(versions.filter((v) => v && v.snapshotStored).map((v) => v.id));
  } catch { return new Set(); }
}

/**
 * Splits a full record into what the cloud project document stores and the snapshot documents to
 * write/delete, given the ids already stored for this project.
 * @returns {{ cloudRecord: object, uploads: {id:string, snapshot:string}[], removed: string[] }}
 */
export function planVersionStorage(record, alreadyStored = new Set()) {
  const uploads = [];
  const versions = (record.versions || []).map((v) => {
    if (!v || typeof v !== 'object') return v;
    const { snapshot, snapshotStored, ...meta } = v;
    if (snapshot) {
      if (!alreadyStored.has(v.id)) {
        const json = JSON.stringify(snapshot);
        if (byteLength(json) > MAX_VERSION_SNAPSHOT_BYTES) throw new Error(`Version “${v.name || v.id}” is too large to store in the cloud. Your local copy remains available; export JSON to keep it.`);
        uploads.push({ id: v.id, snapshot: json });
      }
      return { ...meta, snapshotStored: true };
    }
    // No inline snapshot: it's only still stored if this project actually has the document.
    return alreadyStored.has(v.id) ? { ...meta, snapshotStored: true } : meta;
  });
  const keep = new Set(versions.filter((v) => v?.snapshotStored).map((v) => v.id));
  const removed = [...alreadyStored].filter((id) => !keep.has(id));
  return { cloudRecord: { ...record, versions }, uploads, removed };
}

/** Puts stored snapshots back inline. `snapshots` maps versionId → snapshot JSON string. Versions
 * whose document is missing stay metadata-only (the editor reports "no saved snapshot"). */
export function hydrateVersionSnapshots(record, snapshots) {
  if (!record?.versions?.some((v) => v?.snapshotStored && !v.snapshot)) return record;
  return {
    ...record,
    versions: record.versions.map((v) => {
      if (!v?.snapshotStored || v.snapshot) return v;
      const json = snapshots.get(v.id);
      if (!json) return v;
      try { return { ...v, snapshot: JSON.parse(json) }; } catch { return v; }
    })
  };
}

/** True when the record references snapshots that live in documents (needs hydration). */
export const needsHydration = (record) => !!record?.versions?.some((v) => v?.snapshotStored && !v.snapshot);

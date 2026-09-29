/* Autosave controller: the editor store → local write-ahead cache → revision-checked cloud save.
 *
 * Framework-free (no React, no DOM) so the whole state machine is unit-tested with fake timers
 * (tests/core/autosave.test.mjs). EditorPage wires it to the real services and maps statuses to UI.
 *
 * Two debounce stages:
 *   settle (~400 ms after the store stops changing): serialize the record once and put it in the
 *     local cache as pending — survives a crash or a closed tab;
 *   cloud (~800 ms later): the revision-checked cloud write.
 * The trigger is `rev` (graph/view commits) or a new `versions` array (saving a version or a
 * recovery snapshot doesn't bump `rev`), never `positionsRev`, so a 60 fps drag doesn't serialize
 * the graph on every pointer move.
 *
 * A conflict pauses syncing until `rebase()` (keep this device) or a fresh `attach()` (load cloud).
 *
 * @param {object} o
 * @param {object} o.store      editor store (getState/subscribe/record)
 * @param {Function} o.save     (project, record) → Promise<{ status: 'saved'|'local'|'error'|'conflict', project, error? }>
 * @param {Function} o.cache    (project) → Promise — local write-ahead cache
 * @param {Function} [o.onStatus]   ('editing'|'saving'|'saved'|'local'|'error'|'conflict', error?) → void
 * @param {Function} [o.onConflict] ('on_open'|'on_save') → void
 * @param {object} [o.timers]   { setTimeout, clearTimeout } (fake timers in tests)
 * @param {object} [o.delays]   { settle, cloud, resume }
 */
export function createAutosave({ store, save, cache, onStatus, onConflict, timers = globalThis, delays = {} }) {
  const settleMs = delays.settle ?? 400, cloudMs = delays.cloud ?? 800, resumeMs = delays.resume ?? 1000;
  let project = null;   // the persisted project wrapper (id, revision, serializedState, pending…)
  let latest = null;    // newest record not yet confirmed in the cloud
  let saving = false, stopped = false;
  let settleTimer = null, cloudTimer = null, unsubscribe = null;
  let seen = { rev: -1, versions: null };

  const status = (s, err) => { try { onStatus?.(s, err); } catch { /* UI callback must not break saving */ } };
  const scheduleCloud = (ms) => { timers.clearTimeout(cloudTimer); cloudTimer = timers.setTimeout(flush, ms); };
  const pendingCopy = (record, serializedState) => ({ ...project, name: record.graph?.project?.name || project.name, serializedState, updatedAtMs: Date.now(), pending: true });

  async function snapshot() {
    if (stopped || !project) return;
    const record = store.record();
    const serializedState = JSON.stringify(record);
    if (serializedState === project.serializedState) { latest = null; status('saved'); return; }
    latest = record;
    status('saving');
    await cache(pendingCopy(record, serializedState));
    scheduleCloud(cloudMs);
  }

  async function flush() {
    if (saving || stopped || !latest || !project) return undefined;
    saving = true;
    const record = latest;
    status('saving');
    const result = await Promise.resolve()
      .then(() => save(project, record))
      .catch((error) => ({ status: 'local', error, project }));
    project = result.project || project;
    saving = false;
    if (result.status === 'conflict') { stopped = true; status('conflict'); onConflict?.('on_save'); return result; }
    if (result.status === 'error') status('error', result.error);
    else status(result.status === 'local' ? 'local' : 'saved');
    if (latest !== record) {
      // Edits landed while this save was in flight: cache them and go again.
      if (!stopped) { await cache(pendingCopy(latest, JSON.stringify(latest))); scheduleCloud(cloudMs); }
    } else if (result.status === 'saved') {
      latest = null; // nothing left to write — no redundant save on exit or reconnect
    }
    return result;
  }

  return {
    /** Start autosaving `p` (call right after store.load of its record). */
    attach(p, { conflict = false } = {}) {
      this.detach();
      project = p; latest = null; stopped = !!conflict; saving = false;
      const s = store.getState();
      seen = { rev: s.rev, versions: s.versions };
      unsubscribe = store.subscribe((st) => {
        if (st.rev === seen.rev && st.versions === seen.versions) return;
        seen = { rev: st.rev, versions: st.versions };
        if (!st.dirty || stopped || !project) return;
        status('editing');
        timers.clearTimeout(settleTimer);
        settleTimer = timers.setTimeout(snapshot, settleMs);
      });
      if (conflict) { status('conflict'); onConflict?.('on_open'); }
      else if (p.pending) {
        // Opened with unsynced local edits (offline last time): push them once the page settles.
        try { latest = JSON.parse(p.serializedState); } catch { latest = null; }
        if (latest) scheduleCloud(resumeMs);
      }
    },
    /** Stop listening and cancel timers (no final save). */
    detach() {
      unsubscribe?.(); unsubscribe = null;
      timers.clearTimeout(settleTimer); timers.clearTimeout(cloudTimer);
    },
    /** "Keep this device": resume syncing on top of the reviewed cloud revision. */
    rebase(patch) {
      if (!project) return Promise.resolve(undefined);
      project = { ...project, ...patch };
      stopped = false;
      latest = store.record();
      timers.clearTimeout(cloudTimer);
      return flush();
    },
    /** Stop syncing without resolving (e.g. before "save as new"). */
    pause() { stopped = true; this.detach(); },
    /** Network came back: retry anything unsynced right away. */
    online() { if (latest && !stopped) scheduleCloud(0); },
    /** Unmount: stop, and make one last attempt to write unsynced edits. */
    dispose() {
      this.detach();
      if (latest && project && !stopped && !saving) return Promise.resolve().then(() => save(project, latest)).catch(() => undefined);
      return Promise.resolve(undefined);
    },
    flush,
    get project() { return project; },
    get paused() { return stopped; },
    get pendingRecord() { return latest; }
  };
}

/* Session undo/redo history — a port of the legacy Store's history rules.
 * Undo is session-only and never persisted; saved versions are a separate system (versions.js).
 * Entries are either invertible delta ops ({kind:'ops'}) or, for large structural edits, a full
 * pre-edit snapshot ({kind:'snap'}), exactly as legacy Store.historyEntry decided. */
import { applyDeltaOps, clone, histBytes, CHECKPOINT_EVERY, HISTORY_BUDGET } from '../../../core/graph/index.js';

export const MAX_UNDO = 150;

export function createHistory() {
  return { undo: [], redo: [], bytes: 0, sinceCheckpoint: 0 };
}

/** Legacy Store.historyEntry: snapshot when a structural change is large, else delta ops. */
export function makeEntry(h, label, before, change) {
  const structural = change.kinds.includes('structure') || change.kinds.includes('hierarchy');
  const large = change.ops.length > 1800 || histBytes({ kind: 'ops', ops: change.ops }) > 350000;
  if ((structural && large) || (h.sinceCheckpoint >= CHECKPOINT_EVERY && large)) {
    h.sinceCheckpoint = 0;
    return { label, kind: 'snap', snap: before };
  }
  if (!change.ops.length) return null;
  return { label, kind: 'ops', ops: change.ops, kinds: change.kinds };
}

/** Legacy Store.pushHistory: bounded by entry count and byte budget, keeping at least 4. */
export function push(h, entry, clearRedo = true) {
  h.undo.push(entry);
  h.bytes += histBytes(entry);
  h.sinceCheckpoint++;
  while ((h.undo.length > MAX_UNDO || h.bytes > HISTORY_BUDGET) && h.undo.length > 4) {
    const drop = h.undo.shift();
    h.bytes = Math.max(0, h.bytes - histBytes(drop));
  }
  if (clearRedo) h.redo = [];
}

/** Applies an entry to a copy of `graph` and returns the new graph (never mutates the input). */
export function applyEntry(graph, entry, invert) {
  if (entry.kind === 'snap') return clone(entry.snap);
  const next = clone(graph);
  applyDeltaOps(next, entry.ops, invert);
  return next;
}

/** @returns {{graph, entry}|null} */
export function undo(h, graph) {
  const e = h.undo.pop();
  if (!e) return null;
  const redoEntry = e.kind === 'snap' ? { label: e.label, kind: 'snap', snap: clone(graph) } : { label: e.label, kind: 'ops', ops: e.ops, kinds: e.kinds };
  h.bytes = Math.max(0, h.bytes - histBytes(e));
  h.redo.push(redoEntry);
  return { graph: applyEntry(graph, e, true), entry: e };
}

/** @returns {{graph, entry}|null} */
export function redo(h, graph) {
  const e = h.redo.pop();
  if (!e) return null;
  const undoEntry = e.kind === 'snap' ? { label: e.label, kind: 'snap', snap: clone(graph) } : { label: e.label, kind: 'ops', ops: e.ops, kinds: e.kinds };
  const next = applyEntry(graph, e, false);
  push(h, undoEntry, false);
  return { graph: next, entry: e };
}

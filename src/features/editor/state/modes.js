/* Display modes other than live editing — ported from the legacy Canvas.unionOf / App.startCompare.
 * A comparison or AI proposal is shown as the *union* of both graphs, with every added / changed /
 * removed entity tagged so the canvas can render legacy's green / orange / red diff states. */
import { clone, diff, diffSummary, index } from '../../../core/graph/index.js';

export function unionOf(A, B) {
  const U = clone(B); const status = new Map(); const d = diff(A, B);
  d.nodesAdded.forEach((id) => status.set(id, 'added'));
  d.nodesRenamed.forEach((r) => status.set(r.id, 'modified'));
  d.nodesModified.forEach((r) => { if (!status.has(r.id)) status.set(r.id, 'modified'); });
  d.edgesAdded.forEach((id) => status.set(id, 'added'));
  d.edgesModified.forEach((r) => status.set(r.id, 'modified'));
  d.edgesReconnected.forEach((id) => status.set(id, 'modified'));
  d.modulesChanged.forEach((id) => { const m = U.modules.find((x) => x.id === id); if (m && !status.has(m.nodeId)) status.set(m.nodeId, 'modified'); });
  const Aidx = index(A);
  for (const id of d.modulesDeleted) U.modules.push(clone(Aidx.modules.get(id)));
  for (const id of d.nodesDeleted) { U.nodes.push(clone(Aidx.nodes.get(id))); status.set(id, 'removed'); }
  const have = new Set(U.nodes.map((n) => n.id));
  for (const id of d.edgesDeleted) { const e = Aidx.edges.get(id); if (have.has(e.source) && have.has(e.target)) { U.edges.push(clone(e)); status.set(id, 'removed'); } }
  return { union: U, status, diff: d };
}

/** Legacy App.startCompare: 'current' or a version id on each side. */
export function compareMode(state, aRef, bRef) {
  const pick = (ref) => ref === 'current' ? { g: state.graph, name: 'Current' } : (() => { const v = state.versions.find((x) => x.id === ref); return v ? { g: v.snapshot, name: v.name } : null; })();
  const a = pick(aRef), b = pick(bRef);
  if (!a || !b || !a.g || !b.g) return null;
  const u = unionOf(a.g, b.g);
  return { a: a.g, b: b.g, aRef, bRef, aName: a.name, bName: b.name, union: u.union, status: u.status, diff: u.diff, summary: diffSummary(a.g, b.g, u.diff) };
}

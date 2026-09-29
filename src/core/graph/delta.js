/* FlowBlocks core — Change records and invertible delta ops (undo/redo payloads).
 * Ported verbatim from public/legacy/flowblocks.html (lines 1606–1718); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from './namespace.js';

FB.CHANGE_KINDS = ['positions', 'labels', 'connections', 'hierarchy', 'structure', 'selection', 'metadata'];
FB.HISTORY_BUDGET = 24 * 1024 * 1024;
FB.CHECKPOINT_EVERY = 14;

FB.entityEq = (a, b, keys) => {
  for (const k of keys) {
    const va = a[k], vb = b[k];
    if (Array.isArray(va) || Array.isArray(vb)) {
      if (JSON.stringify(va || []) !== JSON.stringify(vb || [])) return false;
    } else if ((va ?? null) !== (vb ?? null)) return false;
  }
  return true;
};
FB.changeRecord = (before, after) => {
  const kinds = new Set();
  const ops = [];
  const A = FB.buildIndex(before), B = FB.buildIndex(after);
  const nodeKeys = ['label', 'shape', 'type', 'status', 'description', 'owner', 'parent', 'style', 'fillColor', 'align', 'valign', 'scale', 'moduleRef', 'tags', 'w', 'h'];
  for (const n of after.nodes) {
    const o = A.nodes.get(n.id);
    if (!o) { ops.push({ t: 'nadd', n: FB.clone(n) }); kinds.add('structure'); continue; }
    if ((o.x || 0) !== (n.x || 0) || (o.y || 0) !== (n.y || 0) || (o.w || 0) !== (n.w || 0) || (o.h || 0) !== (n.h || 0)) {
      ops.push({ t: 'npos', id: n.id, x0: o.x, y0: o.y, w0: o.w, h0: o.h, x1: n.x, y1: n.y, w1: n.w, h1: n.h });
      kinds.add('positions');
    }
    if (!FB.entityEq(o, n, nodeKeys)) {
      ops.push({ t: 'nrep', id: n.id, from: FB.clone(o), to: FB.clone(n) });
      if (o.label !== n.label || o.type !== n.type || o.status !== n.status || o.shape !== n.shape) kinds.add('labels');
      if ((o.parent || null) !== (n.parent || null)) kinds.add('hierarchy');
      if (o.description !== n.description || o.owner !== n.owner || JSON.stringify(o.tags || []) !== JSON.stringify(n.tags || [])) kinds.add('labels');
    }
  }
  // Record original indices so undo can splice deletes back in place (legacy pushed them at the
  // end — intentional difference #6). Indices are from `before`; invert applies low→high.
  before.nodes.forEach((n, i) => { if (!B.nodes.has(n.id)) { ops.push({ t: 'ndel', n: FB.clone(n), i }); kinds.add('structure'); } });
  const edgeKeys = ['source', 'target', 'label', 'relationshipType', 'description', 'stroke', 'head', 'bidir', 'arrowStyle', 'colorOverride'];
  for (const e of after.edges) {
    const o = A.edges.get(e.id);
    if (!o) { ops.push({ t: 'eadd', e: FB.clone(e) }); kinds.add('connections'); continue; }
    if (!FB.entityEq(o, e, edgeKeys)) {
      ops.push({ t: 'erep', id: e.id, from: FB.clone(o), to: FB.clone(e) });
      kinds.add('connections');
    }
  }
  before.edges.forEach((e, i) => { if (!B.edges.has(e.id)) { ops.push({ t: 'edel', e: FB.clone(e), i }); kinds.add('connections'); } });
  if (JSON.stringify(before.groups || []) !== JSON.stringify(after.groups || [])) {
    ops.push({ t: 'groups', from: FB.clone(before.groups || []), to: FB.clone(after.groups || []) });
    kinds.add('hierarchy');
  }
  if (JSON.stringify(before.modules || []) !== JSON.stringify(after.modules || [])) {
    ops.push({ t: 'modules', from: FB.clone(before.modules || []), to: FB.clone(after.modules || []) });
    kinds.add('hierarchy'); kinds.add('structure');
  }
  if (JSON.stringify(before.notes || []) !== JSON.stringify(after.notes || [])) {
    ops.push({ t: 'notes', from: FB.clone(before.notes || []), to: FB.clone(after.notes || []) });
    kinds.add('labels');
  }
  if (JSON.stringify(before.board || {}) !== JSON.stringify(after.board || {})) {
    ops.push({ t: 'board', from: FB.clone(before.board || {}), to: FB.clone(after.board || {}) });
    kinds.add('metadata');
  }
  if (before.project && after.project && before.project.name !== after.project.name) {
    ops.push({ t: 'pname', from: before.project.name, to: after.project.name });
    kinds.add('metadata');
  }
  if (JSON.stringify(before.metadata || {}) !== JSON.stringify(after.metadata || {})) {
    ops.push({ t: 'meta', from: FB.clone(before.metadata || {}), to: FB.clone(after.metadata || {}) });
    kinds.add('metadata');
  }
  return { kinds: [...kinds], ops };
};
/** Insert `item` at original index `i` when known; otherwise append (legacy / old ops). */
const insertAt = (arr, item, i) => {
  if (typeof i === 'number') arr.splice(Math.min(i, arr.length), 0, item);
  else arr.push(item);
};

FB.applyDeltaOps = (g, ops, invert) => {
  // On invert, restore indexed deletes low→high so splice positions stay valid; other ops keep
  // the usual reverse order after those restores.
  let list;
  if (!invert) list = ops;
  else if (ops.some((op) => (op.t === 'ndel' || op.t === 'edel') && typeof op.i === 'number')) {
    const rev = ops.slice().reverse();
    const ndels = rev.filter((op) => op.t === 'ndel').sort((a, b) => (a.i ?? 0) - (b.i ?? 0));
    const edels = rev.filter((op) => op.t === 'edel').sort((a, b) => (a.i ?? 0) - (b.i ?? 0));
    const rest = rev.filter((op) => op.t !== 'ndel' && op.t !== 'edel');
    list = [...ndels, ...edels, ...rest];
  } else list = ops.slice().reverse();
  const nodeBy = new Map(g.nodes.map((n) => [n.id, n]));
  const edgeBy = new Map(g.edges.map((e) => [e.id, e]));
  const replaceArr = (key, val) => { g[key] = FB.clone(val); };
  for (const op of list) {
    if (op.t === 'npos') {
      const n = nodeBy.get(op.id); if (!n) continue;
      n.x = invert ? op.x0 : op.x1; n.y = invert ? op.y0 : op.y1;
      if (invert) { if (op.w0 !== undefined) n.w = op.w0; if (op.h0 !== undefined) n.h = op.h0; }
      else { if (op.w1 !== undefined) n.w = op.w1; if (op.h1 !== undefined) n.h = op.h1; }
    } else if (op.t === 'nadd') {
      if (invert) { g.nodes = g.nodes.filter((n) => n.id !== op.n.id); nodeBy.delete(op.n.id); }
      else { const n = FB.clone(op.n); g.nodes.push(n); nodeBy.set(n.id, n); }
    } else if (op.t === 'ndel') {
      if (invert) { const n = FB.clone(op.n); insertAt(g.nodes, n, op.i); nodeBy.set(n.id, n); }
      else { g.nodes = g.nodes.filter((n) => n.id !== op.n.id); nodeBy.delete(op.n.id); }
    } else if (op.t === 'nrep') {
      const src = invert ? op.from : op.to;
      const i = g.nodes.findIndex((n) => n.id === op.id);
      if (i >= 0) { g.nodes[i] = FB.clone(src); nodeBy.set(op.id, g.nodes[i]); }
    } else if (op.t === 'eadd') {
      if (invert) { g.edges = g.edges.filter((e) => e.id !== op.e.id); edgeBy.delete(op.e.id); }
      else { const e = FB.clone(op.e); g.edges.push(e); edgeBy.set(e.id, e); }
    } else if (op.t === 'edel') {
      if (invert) { const e = FB.clone(op.e); insertAt(g.edges, e, op.i); edgeBy.set(e.id, e); }
      else { g.edges = g.edges.filter((e) => e.id !== op.e.id); edgeBy.delete(op.e.id); }
    } else if (op.t === 'erep') {
      const src = invert ? op.from : op.to;
      const i = g.edges.findIndex((e) => e.id === op.id);
      if (i >= 0) { g.edges[i] = FB.clone(src); edgeBy.set(op.id, g.edges[i]); }
    } else if (op.t === 'groups' || op.t === 'modules' || op.t === 'notes' || op.t === 'board' || op.t === 'meta') {
      const key = op.t === 'meta' ? 'metadata' : op.t;
      replaceArr(key, invert ? op.from : op.to);
    } else if (op.t === 'pname' && g.project) {
      g.project.name = invert ? op.from : op.to;
    }
  }
};
FB.applyHistoryOps = FB.applyDeltaOps;
FB.histBytes = (e) => {
  try { return JSON.stringify(e.kind === 'snap' ? e.snap : e.ops).length; }
  catch (_) { return 250000; }
};

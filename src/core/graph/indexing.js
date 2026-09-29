/* FlowBlocks core — GraphIR indexes and the uniform-grid spatial index.
 * Ported verbatim from public/legacy/flowblocks.html (lines 1499–1604); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from './namespace.js';

/** Reusable GraphIR indexes. Store keeps one live copy and invalidates it on
 * structure / connection / hierarchy changes. Position-only edits reuse the maps. */
FB.buildIndex = (g) => {
  const nodes = new Map();
  const edges = new Map();
  const modules = new Map();
  const moduleByNode = new Map();
  const groups = new Map();
  const incoming = new Map();
  const outgoing = new Map();
  const children = new Map();
  const groupOf = new Map();
  const groupChildren = new Map();
  const notesByTarget = new Map();
  if (!g) return { nodes, edges, modules, moduleByNode, groups, incoming, outgoing, children, groupOf, groupChildren, notesByTarget };
  for (const n of (g.nodes || [])) {
    nodes.set(n.id, n);
    incoming.set(n.id, []);
    outgoing.set(n.id, []);
    if (n.parent) {
      let kids = children.get(n.parent);
      if (!kids) { kids = []; children.set(n.parent, kids); }
      kids.push(n);
    }
  }
  for (const e of (g.edges || [])) {
    edges.set(e.id, e);
    const out = outgoing.get(e.source);
    if (out) out.push(e); else outgoing.set(e.source, [e]);
    const inn = incoming.get(e.target);
    if (inn) inn.push(e); else incoming.set(e.target, [e]);
  }
  for (const m of (g.modules || [])) { modules.set(m.id, m); moduleByNode.set(m.nodeId, m); }
  for (const gr of (g.groups || [])) {
    groups.set(gr.id, gr);
    if (gr.parentGroupId) {
      let kids = groupChildren.get(gr.parentGroupId);
      if (!kids) { kids = []; groupChildren.set(gr.parentGroupId, kids); }
      kids.push(gr);
    }
    for (const id of (gr.nodeIds || [])) groupOf.set(id, gr.id);
  }
  for (const nt of (g.notes || [])) {
    if (!nt.targetId) continue;
    let list = notesByTarget.get(nt.targetId);
    if (!list) { list = []; notesByTarget.set(nt.targetId, list); }
    list.push(nt);
  }
  return { nodes, edges, modules, moduleByNode, groups, incoming, outgoing, children, groupOf, groupChildren, notesByTarget };
};
FB.index = (g) => {
  if (!g) return FB.buildIndex(g);
  if (g.__idx) return g.__idx;
  // Legacy peeked at the global Store here. The React editor store registers a resolver instead.
  if (FB.indexResolver) { const hit = FB.indexResolver(g); if (hit) return hit; }
  return FB.buildIndex(g);
};

/* Uniform grid spatial index for viewport culling, hit tests, and local routing. */
FB.GridIndex = class {
  constructor(cell) { this.cell = cell || 256; this.cells = new Map(); this.items = new Map(); }
  _key(cx, cy) { return cx + ':' + cy; }
  clear() { this.cells.clear(); this.items.clear(); }
  _cellsFor(x, y, w, h, fn) {
    const c = this.cell;
    const x1 = Math.floor((x - w / 2) / c), y1 = Math.floor((y - h / 2) / c);
    const x2 = Math.floor((x + w / 2) / c), y2 = Math.floor((y + h / 2) / c);
    for (let cx = x1; cx <= x2; cx++) for (let cy = y1; cy <= y2; cy++) fn(this._key(cx, cy));
  }
  insert(id, x, y, w, h) {
    this.remove(id);
    const keys = [];
    this._cellsFor(x, y, w, h, (key) => {
      let set = this.cells.get(key);
      if (!set) { set = new Set(); this.cells.set(key, set); }
      set.add(id); keys.push(key);
    });
    this.items.set(id, { x, y, w, h, keys });
  }
  remove(id) {
    const rec = this.items.get(id); if (!rec) return;
    for (const key of rec.keys) {
      const set = this.cells.get(key);
      if (set) { set.delete(id); if (!set.size) this.cells.delete(key); }
    }
    this.items.delete(id);
  }
  update(id, x, y, w, h) { this.insert(id, x, y, w, h); }
  query(x1, y1, x2, y2) {
    const c = this.cell;
    const out = new Set();
    const cx1 = Math.floor(x1 / c), cy1 = Math.floor(y1 / c);
    const cx2 = Math.floor(x2 / c), cy2 = Math.floor(y2 / c);
    for (let cx = cx1; cx <= cx2; cx++) {
      for (let cy = cy1; cy <= cy2; cy++) {
        const set = this.cells.get(this._key(cx, cy));
        if (!set) continue;
        for (const id of set) {
          const rec = this.items.get(id); if (!rec) continue;
          if (rec.x + rec.w / 2 >= x1 && rec.x - rec.w / 2 <= x2 && rec.y + rec.h / 2 >= y1 && rec.y - rec.h / 2 <= y2) out.add(id);
        }
      }
    }
    return out;
  }
  nearby(x, y, r) { return this.query(x - r, y - r, x + r, y + r); }
};

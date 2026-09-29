/* FlowBlocks core — Module context: visibility, ancestry, locking, module IO.
 * Ported verbatim from public/legacy/flowblocks.html (lines 2469–2574); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from './namespace.js';

/* ============================================================================
 * CONTEXT — which nodes are visible when viewing module `ctx` (null = root)
 * Collapsed modules show as one block. Expanded modules show children inline.
 * ==========================================================================*/
FB.visibleModel = (g, ctx) => {
  const idx = FB.index(g);
  const rep = new Map(); // nodeId → visible nodeId (or null)
  const frames = []; // expanded modules drawn inline: {moduleId, nodeId, members:[visible node ids]}
  const chainOf = (n) => { const chain = [n]; let cur = n; let guard = 0; while (cur.parent && guard++ < 64) { const m = idx.modules.get(cur.parent); if (!m) break; const mn = idx.nodes.get(m.nodeId); if (!mn) break; chain.unshift(mn); cur = mn; } return chain; };
  for (const n of g.nodes) {
    const chain = chainOf(n); // root-most first
    // find index where node.parent === ctx
    let k = chain.findIndex((c) => (c.parent || null) === ctx);
    if (k < 0) { rep.set(n.id, null); continue; }
    let r = chain[k];
    while (r !== n) {
      const mod = idx.moduleByNode.get(r.id);
      if (!mod || mod.collapsed) break;
      k++; r = chain[k];
    }
    rep.set(n.id, r.id);
  }
  const visible = new Set();
  for (const [nid, r] of rep) if (r === nid) visible.add(nid);
  // expanded modules (inside ctx chain) are not drawn as blocks
  for (const m of g.modules) {
    const mn = idx.nodes.get(m.nodeId);
    if (!mn || !visible.has(mn.id) || m.collapsed) continue;
    const members = g.nodes.filter((x) => x.parent === m.id).map((x) => x.id);
    if (members.length) { visible.delete(mn.id); frames.push({ moduleId: m.id, nodeId: mn.id, direct: members }); }
    else { /* empty expanded module stays a block */ }
  }
  // resolve frame members to deepest visible descendants
  for (const f of frames) {
    f.members = g.nodes.filter((x) => visible.has(x.id) && FB.isDescendantOf(g, x.id, f.moduleId)).map((x) => x.id);
  }
  // visible edges
  const edges = [];
  const seen = new Set();
  for (const e of g.edges) {
    const a = rep.get(e.source), b = rep.get(e.target);
    if (!a || !b || !visible.has(a) || !visible.has(b)) {
      // edge to an expanded module node: attach to its frame by keeping on module node id if rep is expanded frame node
      continue;
    }
    if (a === b) continue;
    const direct = a === e.source && b === e.target;
    const key = direct ? e.id : `${a}>${b}`;
    if (seen.has(key)) continue; seen.add(key);
    edges.push({ id: direct ? e.id : `agg_${a}_${b}`, edgeId: e.id, source: a, target: b, aggregated: !direct });
  }
  // external ports when inside a module
  const ports = { inputs: [], outputs: [] };
  if (ctx) {
    for (const e of g.edges) {
      const inS = FB.isDescendantOf(g, e.source, ctx), inT = FB.isDescendantOf(g, e.target, ctx);
      if (!inS && inT) ports.inputs.push({ edgeId: e.id, external: e.source, internal: rep.get(e.target) });
      if (inS && !inT) ports.outputs.push({ edgeId: e.id, external: e.target, internal: rep.get(e.source) });
    }
  }
  const groups = g.groups.filter((gr) => (gr.parent || null) === ctx);
  return { visible, rep, edges, frames, groups, ports };
};

/** `idx` (optional): a prebuilt index for `g`. Pass one when calling this in a loop — without a
 * cached index FB.index rebuilds it on every call, which made whole-graph scans O(N²). */
FB.isDescendantOf = (g, nodeId, moduleId, idx) => {
  idx = idx || g.__idx || FB.index(g);
  let n = idx.nodes.get(nodeId), guard = 0;
  while (n && n.parent && guard++ < 64) {
    if (n.parent === moduleId) return true;
    const m = idx.modules.get(n.parent); if (!m) return false;
    n = idx.nodes.get(m.nodeId);
  }
  return false;
};

FB.modulePath = (g, moduleId) => {
  const idx = FB.index(g);
  const path = []; let m = idx.modules.get(moduleId); let guard = 0;
  while (m && guard++ < 64) { path.unshift(m); const mn = idx.nodes.get(m.nodeId); m = mn && mn.parent ? idx.modules.get(mn.parent) : null; }
  return path;
};

/** True when nodeId is a locked module, or is (recursively) inside one — FBModule.locked
 * blocks its children from being moved or resized even with Edit Mode on. */
FB.isNodeLocked = (g, nodeId) => {
  const idx = FB.index(g);
  let n = idx.nodes.get(nodeId); let guard = 0;
  while (n && guard++ < 64) {
    const mod = idx.moduleByNode.get(n.id);
    if (mod && mod.locked) return true;
    if (!n.parent) return false;
    const pmod = idx.modules.get(n.parent);
    if (!pmod) return false;
    n = idx.nodes.get(pmod.nodeId);
  }
  return false;
};

FB.moduleIO = (g, moduleId, idx) => {
  idx = idx || g.__idx || FB.index(g); // once, not per edge endpoint
  const inputs = [], outputs = [];
  for (const e of g.edges) {
    const inS = FB.isDescendantOf(g, e.source, moduleId, idx), inT = FB.isDescendantOf(g, e.target, moduleId, idx);
    if (!inS && inT) inputs.push(e); if (inS && !inT) outputs.push(e);
  }
  return { inputs, outputs };
};

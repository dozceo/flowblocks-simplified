/* FlowBlocks core — Reconcile a parsed graph into the current one, preserving ids/positions/metadata.
 * Ported verbatim from public/legacy/flowblocks.html (lines 2367–2467); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from '../namespace.js';

/* ============================================================================
 * RECONCILE — merge a freshly parsed graph into the current one so internal
 * ids, positions, metadata, notes and modules survive Mermaid edits.
 * ==========================================================================*/
FB.reconcile = (current, parsed) => {
  const next = FB.clone(parsed);
  next.project = FB.clone(current.project);
  next.notes = FB.clone(current.notes || []);
  const curByMid = new Map(current.nodes.map((n) => [n.mermaidId, n]));
  const curModByNode = new Map(current.modules.map((m) => [m.nodeId, m]));
  const idRemap = new Map();
  for (const n of next.nodes) {
    const old = curByMid.get(n.mermaidId);
    if (!old) { n.x = NaN; n.y = NaN; continue; }
    idRemap.set(n.id, old.id);
    n.id = old.id; n.x = old.x; n.y = old.y;
    for (const k of ['description', 'type', 'status', 'owner', 'tags']) n[k] = FB.clone(old[k]);
  }
  for (const e of next.edges) { e.source = idRemap.get(e.source) || e.source; e.target = idRemap.get(e.target) || e.target; }
  for (const gr of next.groups) gr.nodeIds = gr.nodeIds.map((id) => idRemap.get(id) || id);
  // edges: keep ids for same (source,target,occurrence)
  const pool = new Map();
  for (const e of current.edges) { const k = `${e.source}>${e.target}`; if (!pool.has(k)) pool.set(k, []); pool.get(k).push(e); }
  for (const e of next.edges) {
    const list = pool.get(`${e.source}>${e.target}`);
    if (list && list.length) { const old = list.shift(); e.id = old.id; e.relationshipType = old.relationshipType; e.description = old.description; }
  }
  // subgraphs that used to be modules become modules again
  const curMidById = new Map(current.nodes.map((n) => [n.id, n.mermaidId]));
  const convert = [];
  for (const gr of next.groups) {
    const oldModNode = current.nodes.find((n) => n.mermaidId === gr.mermaidId && curModByNode.has(n.id));
    if (oldModNode) convert.push({ gr, oldModNode });
  }
  void curMidById;
  // Record each subgraph's parent BEFORE converting: converting an outer module re-homes (clears
  // parentGroupId on) the groups nested inside it, and the legacy body read it afterwards — a nested
  // module then lost its parent on every Mermaid round-trip (intentional difference #5).
  const parentOf = new Map(next.groups.map((x) => [x, x.parentGroupId]));
  const depthOf = (x) => { let d = 0, p = parentOf.get(x); while (p && d < 64) { d++; p = parentOf.get(next.groups.find((y) => y.id === p)); } return d; };
  // process outermost first (by nesting depth), so a parent module exists before its children
  convert.sort((a, b) => depthOf(a.gr) - depthOf(b.gr));
  for (const { gr, oldModNode } of convert) {
    const oldMod = curModByNode.get(oldModNode.id);
    const modNode = FB.makeNode(gr.name, { id: oldModNode.id, mermaidId: gr.mermaidId, x: oldModNode.x, y: oldModNode.y, shape: 'rect', type: oldModNode.type, description: oldModNode.description, tags: FB.clone(oldModNode.tags), owner: oldModNode.owner, status: oldModNode.status });
    const parentGroupId = parentOf.get(gr);
    const parentGroup = parentGroupId ? next.groups.find((x) => x.id === parentGroupId) : null;
    const parentMod = parentGroup ? next.modules.find((m) => m.nodeId === (convert.find((c) => c.gr === parentGroup) || {}).oldModNode?.id) : null;
    modNode.parent = parentMod ? parentMod.id : null;
    const mod = Object.assign(FB.clone(oldMod), { name: gr.name });
    next.nodes.push(modNode); next.modules.push(mod);
    if (parentGroup && !parentMod) parentGroup.nodeIds.push(modNode.id);
    for (const nid of gr.nodeIds) { const n = next.nodes.find((x) => x.id === nid); if (n) n.parent = mod.id; }
    // nested groups inside this subgraph belong to module context
    for (const cg of next.groups) if (cg.parentGroupId === gr.id) { cg.parentGroupId = null; cg.parent = mod.id; }
    // edges referencing subgraph id: parser created a plain node with same mermaid id — merge it
    const ghost = next.nodes.find((n) => n.mermaidId === gr.mermaidId && n.id !== modNode.id);
    if (ghost) {
      for (const e of next.edges) { if (e.source === ghost.id) e.source = modNode.id; if (e.target === ghost.id) e.target = modNode.id; }
      next.nodes = next.nodes.filter((n) => n !== ghost);
      for (const x of next.groups) x.nodeIds = x.nodeIds.filter((id) => id !== ghost.id);
    }
  }
  const convertedIds = new Set(convert.map((c) => c.gr.id));
  next.groups = next.groups.filter((x) => !convertedIds.has(x.id));
  // group ids stable by mermaidId
  for (const gr of next.groups) { const old = current.groups.find((x) => x.mermaidId === gr.mermaidId); if (old) gr.id = old.id; }
  for (const gr of next.groups) if (gr.parentGroupId && convertedIds.has(gr.parentGroupId)) gr.parentGroupId = null;
  // group membership must match node context
  for (const gr of next.groups) gr.nodeIds = gr.nodeIds.filter((id) => { const n = next.nodes.find((x) => x.id === id); return n && (n.parent || null) === (gr.parent || null); });
  return next;
};

/**
 * Reconcile leaves brand-new nodes (no matching mermaidId in the current
 * graph) at x:NaN, y:NaN. Nothing downstream lays those out before render,
 * so NaN collapses to the canvas origin and every new node from a big paste
 * stacks on top of the existing, already-positioned content — visually
 * "misplacing" whatever modules were already on the canvas. Grid the stray
 * nodes into fresh, non-overlapping space instead (top-level nodes go below
 * the current bounding box; nodes nested in a module/group are gridded
 * relative to their own parent so they don't pile on their siblings).
 */
FB.placeNewNodes = (g) => {
  const isStray = (n) => !Number.isFinite(n.x) || !Number.isFinite(n.y);
  const topPlaced = g.nodes.filter((n) => !n.parent && !isStray(n));
  const topStray = g.nodes.filter((n) => !n.parent && isStray(n));
  if (topStray.length) {
    const maxY = topPlaced.length ? Math.max(...topPlaced.map((n) => n.y)) : 0;
    const minX = topPlaced.length ? Math.min(...topPlaced.map((n) => n.x)) : 0;
    const startY = maxY + 160;
    const cols = Math.max(1, Math.ceil(Math.sqrt(topStray.length)));
    topStray.forEach((n, i) => { n.x = minX + (i % cols) * 220; n.y = startY + Math.floor(i / cols) * 140; });
  }
  const byParent = new Map();
  for (const n of g.nodes) {
    if (n.parent && isStray(n)) {
      if (!byParent.has(n.parent)) byParent.set(n.parent, []);
      byParent.get(n.parent).push(n);
    }
  }
  for (const list of byParent.values()) {
    const cols = Math.max(1, Math.ceil(Math.sqrt(list.length)));
    list.forEach((n, i) => { n.x = (i % cols) * 200; n.y = Math.floor(i / cols) * 120; });
  }
  return g;
};

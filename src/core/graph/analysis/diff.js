/* FlowBlocks core — Semantic graph diff and its human summary.
 * Ported verbatim from public/legacy/flowblocks.html (lines 3502–3562); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from '../namespace.js';

/* ============================================================================
 * DIFF — deterministic semantic graph diff between two GraphIR snapshots
 * ==========================================================================*/
FB.diff = (a, b) => {
  const A = FB.index(a), B = FB.index(b);
  const d = { nodesAdded: [], nodesDeleted: [], nodesRenamed: [], nodesModified: [], nodesMoved: [], edgesAdded: [], edgesDeleted: [], edgesModified: [], edgesReconnected: [], modulesAdded: [], modulesDeleted: [], modulesChanged: [], notesAdded: [], notesDeleted: [], notesChanged: [] };
  const fields = ['description', 'type', 'status', 'owner', 'shape', 'parent'];
  for (const n of b.nodes) {
    const o = A.nodes.get(n.id);
    if (!o) { d.nodesAdded.push(n.id); continue; }
    if (o.label !== n.label) d.nodesRenamed.push({ id: n.id, from: o.label, to: n.label });
    const changed = fields.filter((f) => (o[f] || '') !== (n[f] || ''));
    if (JSON.stringify(o.tags || []) !== JSON.stringify(n.tags || [])) changed.push('tags');
    if (changed.length) d.nodesModified.push({ id: n.id, fields: changed });
    if (Math.abs((o.x || 0) - (n.x || 0)) > 1 || Math.abs((o.y || 0) - (n.y || 0)) > 1) d.nodesMoved.push(n.id);
  }
  for (const n of a.nodes) if (!B.nodes.has(n.id)) d.nodesDeleted.push(n.id);
  for (const e of b.edges) {
    const o = A.edges.get(e.id);
    if (!o) { d.edgesAdded.push(e.id); continue; }
    if (o.source !== e.source || o.target !== e.target) d.edgesReconnected.push(e.id);
    const ch = ['label', 'relationshipType', 'description', 'stroke', 'head'].filter((f) => (o[f] || '') !== (e[f] || ''));
    if (ch.length) d.edgesModified.push({ id: e.id, fields: ch });
  }
  for (const e of a.edges) if (!B.edges.has(e.id)) d.edgesDeleted.push(e.id);
  for (const m of b.modules) {
    const o = A.modules.get(m.id);
    if (!o) { d.modulesAdded.push(m.id); continue; }
    const kidsA = a.nodes.filter((n) => n.parent === m.id).map((n) => n.id).sort().join();
    const kidsB = b.nodes.filter((n) => n.parent === m.id).map((n) => n.id).sort().join();
    if (o.name !== m.name || kidsA !== kidsB) d.modulesChanged.push(m.id);
  }
  for (const m of a.modules) if (!B.modules.has(m.id)) d.modulesDeleted.push(m.id);
  const na = new Map(a.notes.map((x) => [x.id, x])), nb = new Map(b.notes.map((x) => [x.id, x]));
  for (const [id, x] of nb) { const o = na.get(id); if (!o) d.notesAdded.push(id); else if (o.title !== x.title || o.body !== x.body || o.kind !== x.kind) d.notesChanged.push(id); }
  for (const id of na.keys()) if (!nb.has(id)) d.notesDeleted.push(id);
  d.isEmpty = Object.entries(d).every(([k, v]) => k === 'nodesMoved' || !Array.isArray(v) || v.length === 0);
  return d;
};

FB.diffSummary = (a, b, d) => {
  const A = FB.index(a), B = FB.index(b);
  const name = (id) => (B.nodes.get(id) || A.nodes.get(id) || {}).label || 'a block';
  const list = (arr) => { const xs = arr.slice(0, 4).map((s) => `“${s}”`); if (arr.length > 4) xs.push(`${arr.length - 4} more`); return xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]; };
  const edgeName = (id, G) => { const e = G.edges.get(id); if (!e) return 'a connection'; const s = (G.nodes.get(e.source) || {}).label, t = (G.nodes.get(e.target) || {}).label; return `${s} → ${t}`; };
  const parts = [];
  if (d.nodesAdded.length) parts.push(`added ${list(d.nodesAdded.map(name))}`);
  if (d.nodesDeleted.length) parts.push(`removed ${list(d.nodesDeleted.map(name))}`);
  if (d.nodesRenamed.length) parts.push(`renamed ${list(d.nodesRenamed.map((r) => `${r.from}” to “${r.to}`))}`);
  if (d.edgesAdded.length) parts.push(`connected ${list(d.edgesAdded.map((id) => edgeName(id, B)))}`);
  if (d.edgesDeleted.length) parts.push(`dropped the ${list(d.edgesDeleted.map((id) => edgeName(id, A)))} dependency`);
  if (d.edgesReconnected.length) parts.push(`rewired ${d.edgesReconnected.length} connection${d.edgesReconnected.length > 1 ? 's' : ''}`);
  if (d.modulesAdded.length) parts.push(`introduced the ${list(d.modulesAdded.map((id) => B.modules.get(id).name))} module`);
  if (d.modulesChanged.length) parts.push(`reshaped ${list(d.modulesChanged.map((id) => B.modules.get(id).name))}`);
  if (d.nodesModified.length) parts.push(`updated details on ${d.nodesModified.length} block${d.nodesModified.length > 1 ? 's' : ''}`);
  const nn = d.notesAdded.length + d.notesChanged.length + d.notesDeleted.length;
  if (nn) parts.push(`changed ${nn} annotation${nn > 1 ? 's' : ''}`);
  if (!parts.length) return d.nodesMoved.length ? `Only the layout changed (${d.nodesMoved.length} block${d.nodesMoved.length > 1 ? 's' : ''} moved).` : 'No structural differences.';
  const s = parts.join('; ');
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
};

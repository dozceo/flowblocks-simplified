/* Portable module bundles (legacy IO.exportModuleBundle / importModuleBundle): one module's
 * subgraph plus all memory attached to it and its children, as a single self-contained JSON file
 * (blobs inlined as data URLs) another FlowBlocks project can import. */
import { clone, index, isDescendantOf, sanitizeId, uid } from '../../../core/graph/index.js';
import { Memory } from './memory.js';

const toDataUrl = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });

/** @returns {Promise<{ name: string, json: string, moduleName: string } | null>} */
export async function buildModuleBundle(g, moduleId) {
  const mod = g.modules.find((m) => m.id === moduleId); if (!mod) return null;
  const idx = index(g); // once, not per node
  const nodeIds = new Set([mod.nodeId, ...g.nodes.filter((n) => isDescendantOf(g, n.id, moduleId, idx)).map((n) => n.id)]);
  const nodes = clone(g.nodes.filter((n) => nodeIds.has(n.id)));
  const edges = clone(g.edges.filter((e) => nodeIds.has(e.source) && nodeIds.has(e.target)));
  const modules = clone(g.modules.filter((m) => nodeIds.has(m.nodeId)));
  const groups = clone(g.groups.filter((gr) => gr.nodeIds.every((id) => nodeIds.has(id))));
  const memItems = (await Memory.listAll()).filter((it) => nodeIds.has(it.targetId));
  const memory = await Promise.all(memItems.map(async (it) => {
    if (it.kind !== 'image' && it.kind !== 'pdf') return it;
    const blob = await Memory.getBlob(it.id); if (!blob) return it;
    return { ...it, blobDataUrl: await toDataUrl(blob) };
  }));
  const bundle = { format: 'flowblocks.module_bundle', formatVersion: 1, exportedAt: new Date().toISOString(), module: { name: mod.name }, graph: { nodes, edges, modules, groups }, memory };
  return { name: `${sanitizeId(mod.name).toLowerCase() || 'module'}.flowblocks-module.json`, json: JSON.stringify(bundle, null, 2), moduleName: mod.name };
}

/** Grafts a bundle in as new top-level content of the live project (fresh ids throughout, so it
 * never collides with what's already there), then its memory. `edit` is graphActions.edit, which
 * returns the mutator's result only when the change actually committed. */
export async function importModuleBundle(text, edit) {
  const data = JSON.parse(text);
  if (data.format !== 'flowblocks.module_bundle') return { ok: false, error: 'That file is not a FlowBlocks module bundle.' };
  const idMap = new Map();
  const remap = (id) => { if (!id) return id; if (!idMap.has(id)) idMap.set(id, uid(id.split('_')[0] || 'x')); return idMap.get(id); };
  const committed = edit(`Import module "${data.module.name}"`, (d) => {
    for (const n of data.graph.nodes) { const nn = { ...n, id: remap(n.id), parent: n.parent ? remap(n.parent) : null }; delete nn.statusChangedAt; d.nodes.push(nn); }
    for (const e of data.graph.edges) d.edges.push({ ...e, id: uid('e'), source: remap(e.source), target: remap(e.target) });
    for (const m of data.graph.modules) d.modules.push({ ...m, id: remap(m.id), nodeId: remap(m.nodeId) });
    for (const gr of data.graph.groups) d.groups.push({ ...gr, id: remap(gr.id), parent: gr.parent ? remap(gr.parent) : null, parentGroupId: gr.parentGroupId ? remap(gr.parentGroupId) : null, nodeIds: gr.nodeIds.map(remap) });
    return true;
  });
  // Refused (preview mode), failed or plan-limited: the store already told the user why.
  if (committed !== true) return { ok: false, error: null };
  let memCount = 0;
  for (const it of data.memory || []) {
    const targetId = remap(it.targetId); if (!targetId) continue;
    if (it.kind === 'text') await Memory.addText(it.targetType, targetId, it.title, it.body, it.tags);
    else if (it.kind === 'link') { try { await Memory.addLink(it.targetType, targetId, it.title, it.url, it.tags); } catch { continue; } } // unsafe scheme: skip it
    else if (it.blobDataUrl) { const blob = await (await fetch(it.blobDataUrl)).blob(); await Memory.addBlob(it.targetType, targetId, it.kind, it.title, blob, it.tags); }
    else continue;
    memCount++;
  }
  return { ok: true, name: data.module.name, blocks: data.graph.nodes.length, memCount };
}

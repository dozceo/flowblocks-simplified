/* FlowBlocks core — Pure mutation helpers (FB.mut) used by the editor and AI ops.
 * Ported verbatim from public/legacy/flowblocks.html (lines 2576–2775); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from './namespace.js';

/* ============================================================================
 * MUTATIONS — pure helpers used by UI and AI ops. All operate on a draft graph.
 * ==========================================================================*/
FB.mut = {
  deleteNodes(g, ids) {
    const kill = new Set(ids);
    // deleting a module deletes its contents
    let grew = true;
    while (grew) {
      grew = false;
      for (const m of g.modules) if (kill.has(m.nodeId)) for (const n of g.nodes) if (n.parent === m.id && !kill.has(n.id)) { kill.add(n.id); grew = true; }
    }
    const killMods = new Set(g.modules.filter((m) => kill.has(m.nodeId)).map((m) => m.id));
    g.nodes = g.nodes.filter((n) => !kill.has(n.id));
    const deadEdges = new Set(g.edges.filter((e) => kill.has(e.source) || kill.has(e.target)).map((e) => e.id));
    g.edges = g.edges.filter((e) => !deadEdges.has(e.id));
    g.modules = g.modules.filter((m) => !killMods.has(m.id));
    for (const gr of g.groups) gr.nodeIds = gr.nodeIds.filter((id) => !kill.has(id));
    g.groups = g.groups.filter((gr) => !(gr.parent && killMods.has(gr.parent)));
    g.notes = g.notes.filter((nt) => !((nt.targetType === 'node' || nt.targetType === 'module') && kill.has(nt.targetId)) && !(nt.targetType === 'edge' && deadEdges.has(nt.targetId)));
    return kill;
  },
  deleteEdges(g, ids) {
    const kill = new Set(ids);
    g.edges = g.edges.filter((e) => !kill.has(e.id));
    g.notes = g.notes.filter((nt) => !(nt.targetType === 'edge' && kill.has(nt.targetId)));
  },
  duplicate(g, ids, offset) {
    const idx = FB.index(g);
    const map = new Map();
    const copyNode = (n, parentOverride) => {
      const c = FB.clone(n); c.id = FB.uid('n'); c.mermaidId = ''; c.x = n.x + offset; c.y = n.y + offset;
      if (parentOverride !== undefined) c.parent = parentOverride;
      map.set(n.id, c.id); g.nodes.push(c);
      const mod = idx.moduleByNode.get(n.id);
      if (mod) {
        const nm = FB.clone(mod); nm.id = FB.uid('m'); nm.nodeId = c.id; nm.sourceModuleId = mod.id; nm.linked = false; g.modules.push(nm);
        for (const kid of g.nodes.filter((k) => k.parent === mod.id && !map.has(k.id))) copyNode(kid, nm.id);
      }
      return c;
    };
    const created = [];
    for (const id of ids) { const n = idx.nodes.get(id); if (n && !map.has(id)) created.push(copyNode(n)); }
    for (const e of g.edges.slice()) {
      if (map.has(e.source) && map.has(e.target)) g.edges.push(Object.assign(FB.clone(e), { id: FB.uid('e'), source: map.get(e.source), target: map.get(e.target) }));
    }
    return created.map((c) => c.id);
  },
  createModule(g, ids, name, opts) {
    const idx = FB.index(g);
    const members = ids.map((id) => idx.nodes.get(id)).filter(Boolean);
    if (!members.length) return null;
    const o = opts || {};
    const ctx = members[0].parent || null;
    const same = members.filter((n) => (n.parent || null) === ctx);
    if (!same.length) return null;
    const cx = same.reduce((s, n) => s + n.x, 0) / same.length;
    const cy = same.reduce((s, n) => s + n.y, 0) / same.length;
    const extra = { parent: ctx, x: cx, y: cy, type: 'module' };
    if (o.fillColor) extra.fillColor = o.fillColor;
    if (o.shape) extra.shape = o.shape;
    const modNode = FB.makeNode(name || 'Module', extra);
    const mod = { id: FB.uid('m'), nodeId: modNode.id, name: modNode.label, collapsed: o.collapsed !== false, masterModuleId: null, linked: false, moduleVersion: 1, sourceModuleId: null };
    g.nodes.push(modNode); g.modules.push(mod);
    const taken = new Set(same.map((n) => n.id));
    // normalize child positions around origin so entering the module shows them centered
    for (const n of same) { n.parent = mod.id; n.x -= cx; n.y -= cy; }
    if (!o.keepGroups) {
      for (const gr of g.groups) gr.nodeIds = gr.nodeIds.filter((id) => !taken.has(id));
    } else {
      for (const gr of g.groups) {
        const inside = gr.nodeIds.filter((id) => taken.has(id));
        if (!inside.length) continue;
        if (inside.length === gr.nodeIds.length) gr.parent = mod.id;
        else gr.nodeIds = gr.nodeIds.filter((id) => !taken.has(id));
      }
    }
    return mod;
  },
  convertGroupToModule(g, groupId, opts) {
    const o = opts || {};
    const gr = (g.groups || []).find((x) => x.id === groupId);
    if (!gr || !gr.nodeIds || !gr.nodeIds.length) return null;
    const nested = [];
    const walk = (id) => {
      for (const child of g.groups.filter((x) => x.parentGroupId === id)) {
        nested.push(child);
        walk(child.id);
      }
    };
    walk(gr.id);
    const memberIds = [...new Set([...gr.nodeIds, ...nested.flatMap((x) => x.nodeIds || [])])];
    const appearance = { fillColor: gr.color, keepGroups: true, collapsed: o.collapsed !== false };
    g.groups = g.groups.filter((x) => x.id !== gr.id);
    for (const child of nested) {
      if (child.parentGroupId === gr.id) child.parentGroupId = null;
    }
    const mod = FB.mut.createModule(g, memberIds, gr.name || 'Module', appearance);
    if (!mod) return null;
    for (const child of nested) {
      if ((g.groups || []).some((x) => x.id === child.id)) child.parent = mod.id;
    }
    for (const nt of g.notes) {
      if (nt.targetType === 'group' && nt.targetId === groupId) {
        nt.targetType = 'module';
        nt.targetId = mod.nodeId;
      }
    }
    return mod;
  },
  dissolveModule(g, moduleId) {
    const idx = FB.index(g);
    const mod = idx.modules.get(moduleId); if (!mod) return;
    const mn = idx.nodes.get(mod.nodeId);
    for (const n of g.nodes) if (n.parent === moduleId) { n.parent = mn.parent || null; n.x += mn.x; n.y += mn.y; }
    for (const gr of g.groups) if (gr.parent === moduleId) gr.parent = mn.parent || null;
    for (const e of g.edges) {
      // edges pointing at the module node become dangling — drop them (children already carry real edges)
      if (e.source === mn.id || e.target === mn.id) e.__drop = true;
    }
    g.edges = g.edges.filter((e) => !e.__drop);
    g.nodes = g.nodes.filter((n) => n.id !== mn.id);
    g.modules = g.modules.filter((m) => m.id !== moduleId);
    for (const nt of g.notes) if (nt.targetId === mn.id) { nt.targetType = 'project'; nt.targetId = null; }
  },
  createGroup(g, ids, name) {
    const idx = FB.index(g);
    const members = ids.map((id) => idx.nodes.get(id)).filter(Boolean);
    if (!members.length) return null;
    const ctx = members[0].parent || null;
    const set = new Set(members.filter((n) => (n.parent || null) === ctx).map((n) => n.id));
    for (const gr of g.groups) gr.nodeIds = gr.nodeIds.filter((id) => !set.has(id));
    const gr = { id: FB.uid('g'), name: name || 'Group', mermaidId: '', nodeIds: [...set], parentGroupId: null, parent: ctx };
    g.groups.push(gr);
    g.groups = g.groups.filter((x) => x.nodeIds.length || g.groups.some((y) => y.parentGroupId === x.id));
    return gr;
  },
  convertOneGroupInBatch(g, gr, consumed, opts) {
    if (!g || !g.groups) return null;
    if (!g.groups.some((x) => x.id === gr.id)) return null;
    if (!gr.nodeIds || !gr.nodeIds.length) {
      g.groups = g.groups.filter((x) => x.id !== gr.id);
      return null;
    }
    const o = opts || {};
    const idx = FB.index(g);
    const liveIds = gr.nodeIds.filter((id) => (idx && idx.nodes ? idx.nodes.has(id) : g.nodes.some((n) => n.id === id)) && !consumed.has(id));
    if (!liveIds.length) {
      g.groups = g.groups.filter((x) => x.id !== gr.id);
      return null;
    }
    gr.nodeIds = liveIds;
    const parentGroupId = gr.parentGroupId;
    const mod = FB.mut.convertGroupToModule(g, gr.id, { collapsed: o.collapsed !== false });
    if (mod) {
      consumed.add(mod.nodeId);
      for (const n of g.nodes) if (n.parent === mod.id) consumed.add(n.id);
      if (parentGroupId) {
        const p = g.groups.find((x) => x.id === parentGroupId);
        if (p && !p.nodeIds.includes(mod.nodeId)) p.nodeIds.push(mod.nodeId);
      }
      return mod;
    }
    return null;
  },
  convertAllGroupsToModules(g, opts) {
    if (!g || !g.groups || !g.groups.length) return [];
    const o = opts || {};
    const getDepth = (gr) => {
      let d = 0; let cur = gr; const seen = new Set();
      while (cur && cur.parentGroupId && !seen.has(cur.parentGroupId)) {
        seen.add(cur.parentGroupId);
        cur = g.groups.find((x) => x.id === cur.parentGroupId);
        if (cur) d++;
      }
      return d;
    };
    // Deepest first so a parent group receives the child module node instead of
    // duplicating already-converted membership.
    const sorted = [...g.groups].sort((a, b) => getDepth(b) - getDepth(a));
    const createdModules = [];
    const consumed = new Set();
    for (const gr of sorted) {
      const mod = FB.mut.convertOneGroupInBatch(g, gr, consumed, o);
      if (mod) createdModules.push(mod);
    }
    return createdModules;
  },
  moveToModule(g, nodeId, moduleId) {
    const idx = FB.index(g);
    const n = idx.nodes.get(nodeId); if (!n) return false;
    if (moduleId) {
      const m = idx.modules.get(moduleId); if (!m) return false;
      if (m.nodeId === nodeId || FB.isDescendantOf(g, m.nodeId, idx.moduleByNode.get(nodeId)?.id)) return false;
    }
    n.parent = moduleId || null;
    for (const gr of g.groups) gr.nodeIds = gr.nodeIds.filter((id) => id !== nodeId);
    return true;
  }
};

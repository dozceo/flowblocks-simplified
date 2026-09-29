/* graphActions — the only way UI, keyboard, command palette and AI change the graph.
 * Each action is one undoable commit (or one transaction) on the editor store, so undo,
 * autosave, versioning, analytics and AI all share a single mutation pipeline.
 * Behaviour, labels and defaults follow the legacy App.* handlers they replace. */
import {
  analyze, applyOps, clamp, clone, diff, makeEdge, makeNode, mut, parseMermaid, placeNewNodes,
  reconcile, uid, validateProposal, visibleModel
} from '../../../core/graph/index.js';
import { ensurePositions as ensurePositionsPure } from '../../../core/graph/geometry.js';
import { compareMode, unionOf } from './modes.js';

const NOTE_KINDS = ['note', 'decision', 'assumption', 'risk'];

export function createGraphActions(store, { notify = () => {}, track = () => {}, getSizer = null } = {}) {
  const S = () => store.getState();
  /** Legacy guardLive: every edit is refused while previewing a version, compare or AI proposal. */
  const live = () => {
    if (S().editorMode === 'live') return true;
    notify('warn', 'Leave the preview to edit.');
    return false;
  };
  const ctx = () => S().context.activeModuleId;

  const actions = {
    /** Generic, live-guarded commit — legacy Inspector.edit / Store.commit(label, fn). Every small
     * field edit (alignment, colour, lock, tags…) still goes through the one mutation pipeline. */
    edit(label, fn, meta) {
      if (!live()) return undefined;
      return store.commit(label, fn, meta || { source: 'inspector' });
    },
    /** Same, applied to a set of blocks. */
    editNodes(label, ids, fn) {
      const set = new Set(ids);
      return actions.edit(label, (g) => { for (const n of g.nodes) if (set.has(n.id)) fn(n); });
    },

    /* ---------- blocks ---------- */
    createNode({ x = 0, y = 0, label, ...extra } = {}) {
      if (!live()) return null;
      const id = store.commit('Add block', (g) => { const n = makeNode(label || 'New block', { parent: ctx(), ...extra, x: Math.round(x), y: Math.round(y) }); g.nodes.push(n); return n.id; });
      if (id) { store.select([id]); track('node_created'); }
      return id || null;
    },
    /** Legacy quickAddAt: a new block connected from `fromId`, in the source block's module. */
    createConnectedNode(fromId, { x, y, label }) {
      if (!live() || !String(label || '').trim()) return null;
      const from = store.index().nodes.get(fromId);
      const parent = from ? (from.parent || null) : ctx();
      const res = store.commit('Add connected block', (g) => {
        const n = makeNode(String(label).trim().slice(0, 120), { parent, x: Math.round(x), y: Math.round(y) });
        const e = makeEdge(fromId, n.id);
        g.nodes.push(n); g.edges.push(e);
        return { nodeId: n.id, edgeId: e.id };
      });
      if (res) { store.select([res.nodeId]); track('node_created'); track('edge_created'); }
      return res || null;
    },
    renameNode(id, label) {
      const v = String(label || '').trim();
      const cur = store.index().nodes.get(id);
      if (!live() || !v || !cur || v === cur.label) return false;
      return store.commit('Rename block', (g) => {
        const n = g.nodes.find((k) => k.id === id); if (!n) return false;
        n.label = v.slice(0, 120);
        const m = g.modules.find((mm) => mm.nodeId === id); if (m) m.name = n.label;
        return true;
      }) === true;
    },
    /** Field edits from the inspector. `patch` keys are GraphIR node fields; label keeps the module name in sync. */
    updateNode(id, patch, label = 'Edit block') {
      if (!live()) return false;
      return store.commit(label, (g) => {
        const n = g.nodes.find((k) => k.id === id); if (!n) return false;
        for (const [k, v] of Object.entries(patch)) {
          if (k === 'id' || k === 'parent') continue; // identity and hierarchy change through their own actions
          if (v === undefined) delete n[k]; else n[k] = v;
        }
        if (typeof patch.label === 'string') { n.label = patch.label.slice(0, 120); const m = g.modules.find((mm) => mm.nodeId === id); if (m) m.name = n.label; }
        if ('status' in patch) n.statusChangedAt = Date.now();
        return true;
      }) === true;
    },
    deleteSelection() {
      if (!live()) return false;
      const sel = S().selection;
      const nodes = [...sel.nodes], edges = [...sel.edges], group = sel.group;
      if (!nodes.length && !edges.length && !group) return false;
      const label = nodes.length ? `Delete ${nodes.length > 1 ? nodes.length + ' blocks' : 'block'}` : edges.length ? `Delete ${edges.length > 1 ? 'connections' : 'connection'}` : 'Ungroup';
      store.commit(label, (g) => {
        if (group && !nodes.length) g.groups = g.groups.filter((x) => x.id !== group);
        mut.deleteEdges(g, edges); mut.deleteNodes(g, nodes);
      });
      store.clearSelection();
      notify('ok', label.replace('Delete', 'Deleted'), { undo: true });
      return true;
    },
    duplicateSelection(offset = 36) {
      const ids = [...S().selection.nodes];
      if (!live() || !ids.length) return null;
      const created = store.commit('Duplicate', (g) => mut.duplicate(g, ids, offset));
      if (created) store.select(created);
      return created || null;
    },
    /** Arrow-key nudge. One commit per keypress, as in the legacy editor. */
    nudge(dx, dy) {
      const sel = S().selection.nodes;
      if (!live() || !sel.size) return;
      store.commit('Nudge', (g) => { for (const n of g.nodes) if (sel.has(n.id)) { n.x += dx; n.y += dy; } }, { source: 'drag' });
    },
    scaleSelection(factor, isAbsolute = false) {
      if (!live()) return null;
      const ids = [...S().selection.nodes];
      if (!ids.length) { notify('info', 'Select blocks to scale'); return null; }
      let last = 1;
      store.commit(ids.length > 1 ? `Scale ${ids.length} blocks` : 'Scale block', (g) => {
        for (const id of ids) {
          const n = g.nodes.find((q) => q.id === id); if (!n) continue;
          const cur = typeof n.scale === 'number' && n.scale > 0 ? n.scale : 1;
          n.scale = clamp(Math.round((isAbsolute ? factor : cur * factor) * 100) / 100, 0.4, 3);
          last = n.scale;
        }
      });
      return last;
    },
    /** Expand (factor > 1) or compact the spacing of everything visible in the current context. */
    scaleDiagram(factor) {
      if (!live()) return false;
      const g0 = S().graph;
      const ids = [...visibleModel(g0, ctx()).visible];
      if (ids.length < 2) { notify('info', 'Need at least 2 blocks to adjust spacing'); return false; }
      const nodes = ids.map((id) => store.index().nodes.get(id)).filter(Boolean);
      const cx = nodes.reduce((s, n) => s + n.x, 0) / nodes.length;
      const cy = nodes.reduce((s, n) => s + n.y, 0) / nodes.length;
      const set = new Set(ids);
      store.commit(factor > 1 ? 'Expand diagram spacing' : 'Compact diagram spacing', (g) => {
        for (const n of g.nodes) if (set.has(n.id)) { n.x = Math.round(cx + (n.x - cx) * factor); n.y = Math.round(cy + (n.y - cy) * factor); }
      });
      return true;
    },
    /** Writes computed layout positions (world coordinates of the current context) as one commit. */
    applyPositions(positions, label = 'Auto layout') {
      if (!live()) return false;
      const map = positions instanceof Map ? positions : new Map(positions);
      return store.commit(label, (g) => {
        let moved = false;
        for (const n of g.nodes) { const p = map.get(n.id); if (p && (n.x !== Math.round(p.x) || n.y !== Math.round(p.y))) { n.x = Math.round(p.x); n.y = Math.round(p.y); moved = true; } }
        return moved;
      }) === true;
    },

    /* ---------- connections ---------- */
    connect(source, target) {
      if (!live() || source === target) return null;
      if (S().graph.edges.some((e) => e.source === source && e.target === target)) { notify('info', 'These blocks are already connected.'); return null; }
      const id = store.commit('Connect blocks', (g) => { const e = makeEdge(source, target); g.edges.push(e); return e.id; });
      if (id) track('edge_created');
      return id || null;
    },
    reconnect(edgeId, end, target) {
      if (!live() || (end !== 'source' && end !== 'target')) return false;
      return store.commit('Reconnect', (g) => {
        const e = g.edges.find((x) => x.id === edgeId); if (!e) return false;
        if ((end === 'source' ? e.target : e.source) === target) return false;
        e[end] = target;
        return true;
      }) === true;
    },
    updateEdge(id, patch, label = 'Edit connection') {
      if (!live()) return false;
      return store.commit(label, (g) => {
        const e = g.edges.find((x) => x.id === id); if (!e) return false;
        for (const [k, v] of Object.entries(patch)) { if (k === 'id') continue; if (v === undefined) delete e[k]; else e[k] = v; }
        return true;
      }) === true;
    },
    deleteEdges(ids) { if (!live() || !ids.length) return; store.commit(ids.length > 1 ? 'Delete connections' : 'Delete connection', (g) => mut.deleteEdges(g, ids)); },

    /* ---------- groups (visual/logical membership — never node.parent) ---------- */
    createGroup(ids = [...S().selection.nodes], name = 'Group') {
      if (!live() || !ids.length) return null;
      const gr = store.commit('Create group', (g) => mut.createGroup(g, ids, name));
      if (gr) store.selectGroup(gr.id);
      return gr || null;
    },
    updateGroup(id, patch, label = 'Edit group') {
      if (!live()) return false;
      return store.commit(label, (g) => { const x = g.groups.find((k) => k.id === id); if (!x) return false; for (const [k, v] of Object.entries(patch)) if (!['id', 'nodeIds', 'parent', 'parentGroupId'].includes(k)) x[k] = v; return true; }) === true;
    },
    convertGroupToModule(groupId) {
      if (!live()) return null;
      const gr = S().graph.groups.find((x) => x.id === groupId);
      if (!gr) return null;
      const mod = store.commit('Convert group to module', (g) => mut.convertGroupToModule(g, groupId));
      if (mod) { store.select([mod.nodeId]); notify('ok', `Converted “${gr.name}” to a module.`); track('module_created'); }
      else store.clearSelection();
      return mod || null;
    },
    /** Legacy ran this in cancellable batches; the result is identical (same order and consumed-set rules). One undo entry. */
    convertAllGroupsToModules() {
      if (!live()) return [];
      const total = S().graph.groups.length;
      if (!total) { notify('warn', 'No groups in this system to convert.'); return []; }
      const created = store.commit(`Convert ${total} group${total === 1 ? '' : 's'} to module${total === 1 ? '' : 's'}`, (g) => mut.convertAllGroupsToModules(g, { collapsed: true })) || [];
      const count = created.length || total;
      store.clearSelection();
      notify('ok', `Converted ${count} group${count === 1 ? '' : 's'} to module${count === 1 ? '' : 's'}.`);
      return created;
    },

    /* ---------- modules (nested graph contexts; node.parent = module id) ---------- */
    createModule(ids = [...S().selection.nodes]) {
      if (!live()) return null;
      if (!ids.length) { notify('info', 'Select blocks to turn into a module.'); return null; }
      const mod = store.commit('Create module', (g) => mut.createModule(g, ids, ids.length === 1 ? `${g.nodes.find((n) => n.id === ids[0]).label} module` : 'New module'));
      if (!mod) return null;
      store.select([mod.nodeId]);
      notify('ok', 'Module created. Double-click it to open.');
      track('module_created');
      return mod;
    },
    setModuleCollapsed(moduleId, collapsed) {
      if (!live()) return;
      store.commit(collapsed ? 'Collapse module' : 'Expand module', (g) => { const m = g.modules.find((x) => x.id === moduleId); if (m) m.collapsed = collapsed; });
      if (collapsed) { const m = S().graph.modules.find((x) => x.id === moduleId); if (m) store.select([m.nodeId]); }
    },
    setModuleLocked(moduleId, locked) {
      if (!live()) return;
      store.commit(locked ? 'Lock module' : 'Unlock module', (g) => { const m = g.modules.find((x) => x.id === moduleId); if (m) m.locked = !!locked; });
    },
    collapseAllModules() {
      if (!live()) return;
      store.commit('Collapse all modules', (g) => { for (const m of g.modules) m.collapsed = true; });
      notify('ok', 'Collapsed all modules');
    },
    expandThisLevel() {
      if (!live()) return;
      const c = ctx();
      store.commit('Expand this level', (g) => {
        for (const m of g.modules) { const mn = g.nodes.find((n) => n.id === m.nodeId); if ((mn && (mn.parent || null) === (c || null)) || (!mn && !c)) m.collapsed = false; }
      });
      notify('ok', 'Expanded this level');
    },
    dissolveModule(moduleId) {
      if (!live()) return;
      store.commit('Dissolve module', (g) => mut.dissolveModule(g, moduleId));
      store.clearSelection();
    },
    /** Move a block into a module (null = the root). Refuses moves that would nest a module inside itself. */
    moveNodeToModule(nodeId, moduleId) {
      if (!live()) return false;
      const ok = store.commit('Move to module', (g) => mut.moveToModule(g, nodeId, moduleId));
      if (ok === false) notify('warn', 'That move would nest a module inside itself.');
      return ok === true;
    },
    enterModule(moduleId) { store.setContext(moduleId); },
    /** Escape / breadcrumb: exit one level. */
    exitModule() {
      const id = ctx(); if (!id) return false;
      const idx = store.index();
      const mn = idx.nodes.get(idx.modules.get(id)?.nodeId);
      store.setContext(mn ? mn.parent || null : null);
      if (mn) store.select([mn.id]);
      return true;
    },

    /* ---------- board ---------- */
    setDirection(direction) {
      const d = String(direction || '').toUpperCase().replace('TD', 'TB');
      if (!live() || !['LR', 'RL', 'TB', 'BT'].includes(d)) return;
      store.commit('Change direction', (g) => { g.board.direction = d; });
    },
    setArrowStyle(style) {
      if (!live() || !['curved', 'straight'].includes(style)) return;
      store.commit(style === 'straight' ? 'Straight arrows' : 'Curved arrows', (g) => { g.board.arrowStyle = style; });
    },
    renameProject(name) {
      const v = String(name || '').trim().slice(0, 160);
      if (!v) return;
      store.commit('Rename project', (g) => { g.project.name = v; });
    },

    /* ---------- annotations (part of the graph; not Rich Memory) ---------- */
    addNote({ kind = 'note', title, body = '', targetType = 'project', targetId = null }) {
      if (!live() || !NOTE_KINDS.includes(kind) || !String(title || '').trim()) return null;
      const id = store.commit(`Add ${kind}`, (g) => {
        const nt = { id: uid('note'), kind, title: String(title).trim().slice(0, 140), body: String(body).slice(0, 2000), targetType, targetId: targetType === 'project' ? null : targetId, createdVersion: S().headVersionId ? (S().versions.find((v) => v.id === S().headVersionId)?.name || '') : '', createdAt: Date.now() };
        g.notes.push(nt);
        return nt.id;
      });
      return id || null;
    },
    updateNote(id, patch) {
      if (!live()) return;
      store.commit('Edit note', (g) => { const nt = g.notes.find((x) => x.id === id); if (!nt) return; for (const k of ['kind', 'title', 'body']) if (typeof patch[k] === 'string') nt[k] = patch[k]; });
    },
    deleteNote(id) { if (!live()) return; store.commit('Delete note', (g) => { g.notes = g.notes.filter((x) => x.id !== id); }); },

    /* ---------- whole-graph changes ---------- */
    replaceGraph(label, next, meta) {
      return store.commit(label, (g) => { const keep = clone(g.project); Object.keys(g).forEach((k) => delete g[k]); Object.assign(g, next); g.project = Object.assign(keep, { name: keep.name }); return true; }, meta) === true;
    },
    /** Import Mermaid into the open project: reconcile (never blind replacement) so ids, positions and rich fields survive. */
    importMermaid(text) {
      if (!live()) return { ok: false };
      const r = parseMermaid(text, { defaultArrowStyle: S().graph.board.arrowStyle });
      if (!r.graph) return { ok: false, errors: r.errors };
      if (S().graph.nodes.length) store.saveVersion('Before import', '', true);
      const next = placeNewNodes(reconcile(S().graph, r.graph));
      store.setContext(null);
      actions.replaceGraph('Import Mermaid', next);
      track('mermaid_imported');
      const skipped = (r.errors || []).length + (r.partial || []).length;
      if (skipped) notify('warn', `Partially supported Mermaid syntax. ${skipped} line(s) were skipped or kept as comments.`);
      return { ok: true, errors: r.errors, partial: r.partial };
    },

    /* ---------- AI proposals: preview first, apply through the same pipeline ---------- */
    /** Validates an AI response and enters proposal mode. Nothing in the graph changes. */
    previewProposal(response, prompt = '') {
      const v = validateProposal(response);
      if (!v.ok) { notify('error', v.error); return null; }
      const proposal = { summary: v.summary, operations: v.operations, mask: v.operations.map(() => true), prompt };
      return actions.recomputeProposal(proposal);
    },
    recomputeProposal(proposal) {
      const res = applyOps(S().graph, proposal.operations, ctx(), proposal.mask);
      // Legacy AI.recompute: new blocks get real positions before they're shown, and the canvas
      // renders the union of before/after so removals stay visible (struck through, red).
      const sizer = getSizer && getSizer();
      if (sizer) ensurePositionsPure(res.graph, sizer); else placeNewNodes(res.graph);
      const u = unionOf(S().graph, res.graph);
      const next = { ...proposal, preview: res.graph, results: res.results, diff: u.diff, union: u.union, status: u.status };
      store.setEditorMode('proposal', { proposal: next });
      store.clearSelection();
      return next;
    },
    toggleProposalOp(i, enabled) {
      const p = S().proposal; if (!p) return;
      const mask = p.mask.slice(); mask[i] = enabled;
      actions.recomputeProposal({ ...p, mask });
    },
    /** Saves a recovery snapshot, then applies the previewed graph as one undoable commit. */
    applyProposal() {
      const p = S().proposal;
      if (S().editorMode !== 'proposal' || !p) return false;
      if (!p.results.some((r, i) => p.mask[i] && r.ok && !r.skipped)) return false;
      store.saveVersion(`Before AI: ${p.prompt.slice(0, 48)}`, '', true);
      store.setEditorMode('live', { proposal: null });
      const ok = actions.replaceGraph(`AI: ${p.prompt.slice(0, 40) || p.summary.slice(0, 40) || 'proposal'}`, placeNewNodes(clone(p.preview)));
      if (ok) { notify('ok', 'Changes applied. A recovery snapshot was saved first.', { undo: true }); track('ai_apply'); }
      return ok;
    },
    rejectProposal(silent = false) {
      if (S().editorMode === 'proposal') store.setEditorMode('live', { proposal: null });
      if (!silent) notify('info', 'Proposal discarded. Nothing changed.');
    },

    /* ---------- read-only display modes (legacy UI.mode preview / compare) ---------- */
    previewVersion(versionId) {
      const v = S().versions.find((x) => x.id === versionId);
      if (!v || !v.snapshot) { notify('warn', 'That version has no saved snapshot.'); return; }
      if (S().editorMode === 'proposal') actions.rejectProposal(true);
      store.setEditorMode('preview', { preview: { version: v, graph: v.snapshot }, compare: null });
      store.clearSelection();
    },
    startCompare(aRef, bRef) {
      if (S().editorMode === 'proposal') actions.rejectProposal(true);
      const c = compareMode(S(), aRef, bRef);
      if (!c) { notify('warn', 'Those versions can’t be compared.'); return; }
      store.setEditorMode('compare', { compare: c, preview: null });
      store.clearSelection();
    },
    exitMode() {
      const m = S().editorMode;
      if (m === 'live') return;
      if (m === 'proposal') { actions.rejectProposal(); return; }
      store.setEditorMode('live', { preview: null, compare: null });
      store.clearSelection();
    },
    restorePreviewed() {
      const p = S().preview; if (!p) return;
      store.setEditorMode('live', { preview: null, compare: null });
      if (store.restoreVersion(p.version.id)) notify('ok', `Restored ${p.version.name}. Your previous state was saved as an automatic snapshot.`);
    },

    /* ---------- geometry ---------- */
    /** Gives every block with a non-finite x/y a real position (legacy Canvas.ensurePositions),
     * scoped per module context. Silent no-op if nothing needs placing. Not undoable on its own —
     * folded into whichever commit needed it, or run once after load. */
    ensurePositions(sizer) {
      if (S().editorMode !== 'live' || !S().graph) return false;
      if (S().graph.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))) return false;
      return store.patchSilently((g) => ensurePositionsPure(g, sizer));
    },

    /* ---------- read-only helpers the UI needs alongside actions ---------- */
    findings: () => analyze(S().graph)
  };
  return actions;
}

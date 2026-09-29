/* The one authoritative editor store. Framework-free; React subscribes through useEditorStore.
 *
 * PERSISTED  graph · versions · headVersionId · viewports · memoryVersions · record passthrough
 * EPHEMERAL  selection · context (active module) · viewport · editorMode · proposal · compare ·
 *            transaction · history (session undo/redo — never persisted)
 *
 * Every graph change goes through commit() (one undo entry) or a transaction (one undo entry for a
 * whole drag/resize). Components never mutate GraphIR; they call graphActions. */
import { buildIndex, changeRecord, clone, setIndexResolver, trackMutation } from '../../../core/graph/index.js';
import { migrateProjectRecord } from '../../../core/project/migrate.js';
import * as History from './history.js';
import { addVersion, namedVersionCount } from './versions.js';

/** Live indexes keyed by graph object, served to FB.index (replaces the legacy Store.idx peek). */
const liveIndexes = new WeakMap();
setIndexResolver((g) => liveIndexes.get(g) || null);

/** Selection mirrors the legacy UI.sel: node ids, edge ids and at most one selected group. */
const emptySelection = () => ({ nodes: new Set(), edges: new Set(), group: null });

/**
 * @param {object} [options]
 * @param {{nodeLimit?:number|null,nodeEdgeLimit?:number|null,versionLimit?:number|null}} [options.limits] plan limits (UX gate only; the backend is the authority)
 * @param {(notice:{kind:'ok'|'warn'|'error'|'limit', message:string, detail?:string})=>void} [options.onNotice]
 */
export function createEditorStore(options = {}) {
  const listeners = new Set();
  let limits = options.limits || {};
  const notice = (kind, message, detail) => { try { options.onNotice?.({ kind, message, detail }); } catch { /* feedback must never break editing */ } };

  let history = History.createHistory();
  let tx = null; // { base: [{id,x,y,w,h}] } while a continuous interaction is running
  let passthrough = {}; // unknown record-level fields, preserved on save

  let state = {
    graph: null, versions: [], headVersionId: null, viewports: {}, memoryVersions: [],
    selection: emptySelection(),
    context: { activeModuleId: null },
    viewport: { x: 0, y: 0, zoom: 1 },
    editorMode: 'live', // live | preview | proposal | compare
    proposal: null, compare: null, preview: null,
    rev: 0, positionsRev: 0, dirty: false,
    canUndo: false, canRedo: false, undoLabel: '', redoLabel: '',
    lastChange: null // { label, kinds, history?, transient? }
  };

  function index(graph) {
    if (!graph) return null;
    let idx = liveIndexes.get(graph);
    if (!idx) { idx = buildIndex(graph); liveIndexes.set(graph, idx); }
    return idx;
  }

  function set(patch) {
    state = { ...state, ...patch, canUndo: history.undo.length > 0, canRedo: history.redo.length > 0, undoLabel: history.undo.at(-1)?.label || '', redoLabel: history.redo.at(-1)?.label || '' };
    for (const fn of listeners) { try { fn(state); } catch (err) { console.error('[editor-store] listener failed', err); } }
  }

  /** Drops selected ids that no longer exist and leaves a module context that was deleted. */
  function reconcileEphemeral(graph) {
    const idx = index(graph);
    const nodes = new Set([...state.selection.nodes].filter((id) => idx.nodes.has(id)));
    const edges = new Set([...state.selection.edges].filter((id) => idx.edges.has(id)));
    const group = state.selection.group && graph.groups.some((x) => x.id === state.selection.group) ? state.selection.group : null;
    const same = nodes.size === state.selection.nodes.size && edges.size === state.selection.edges.size && group === state.selection.group;
    let activeModuleId = state.context.activeModuleId;
    if (activeModuleId && !idx.modules.has(activeModuleId)) activeModuleId = null;
    return {
      selection: same ? state.selection : { nodes, edges, group },
      context: activeModuleId === state.context.activeModuleId ? state.context : { activeModuleId }
    };
  }

  function exceedsLimit(before, after) {
    const limit = limits.nodeEdgeLimit != null ? limits.nodeEdgeLimit : limits.nodeLimit;
    if (limit == null) return null;
    const combined = limits.nodeEdgeLimit != null;
    const count = (g) => (combined ? g.nodes.length + g.edges.length : g.nodes.length);
    // Only growth past the limit is blocked — deletions and edits on an over-limit project never are.
    return count(after) > limit && count(after) > count(before) ? { limit, combined } : null;
  }

  const store = {
    getState: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    index: () => index(state.graph),
    setLimits(next) { limits = next || {}; },

    /* ---------- project load / record ---------- */
    load(input) {
      const { record, repairs, issues } = migrateProjectRecord(input);
      const { graph, versions, headVersionId, viewports, memoryVersions, ...rest } = record;
      passthrough = rest;
      history = History.createHistory(); tx = null;
      const vp = viewports && viewports.root;
      set({
        graph, versions, headVersionId, viewports, memoryVersions,
        selection: emptySelection(), context: { activeModuleId: null },
        viewport: vp ? { x: vp.x || 0, y: vp.y || 0, zoom: vp.k || vp.zoom || 1 } : { x: 0, y: 0, zoom: 1 },
        editorMode: 'live', proposal: null, compare: null, preview: null,
        rev: state.rev + 1, positionsRev: state.positionsRev + 1, dirty: false,
        lastChange: { label: 'Load', kinds: ['structure', 'connections', 'hierarchy', 'positions', 'labels'] }
      });
      return { repairs, issues };
    },
    /** The persistable project record (ephemeral state excluded). */
    record() {
      const g = state.graph;
      return { ...passthrough, id: g.project.id, name: g.project.name, updatedAt: g.project.updatedAt, graph: g, versions: state.versions, headVersionId: state.headVersionId, viewports: state.viewports, memoryVersions: state.memoryVersions };
    },
    markSaved() { if (state.dirty) set({ dirty: false }); },

    /* ---------- the mutation pipeline ---------- */
    /** Runs fn on a draft copy; commits one undo entry if anything changed. Returns fn's result,
     * or undefined when the mutation threw (graph unchanged) or was blocked by a plan limit. */
    commit(label, fn, meta) {
      if (!state.graph) return undefined;
      if (tx) store.commitTransaction('Move');
      const before = state.graph;
      const draft = clone(before);
      let mutated = false;
      const tracked = trackMutation(draft, () => { mutated = true; });
      let result;
      try { result = fn(tracked.draft); }
      catch (err) { console.error(`[editor-store] ${label} failed`, err); notice('error', `${label} failed. Your system is unchanged.`); return undefined; }
      tracked.unwrap(draft);
      if (!mutated) return result;
      const blocked = exceedsLimit(before, draft);
      if (blocked) {
        notice('limit', `${label} was blocked — this project is at its plan limit.`, `This project is at the ${blocked.limit.toLocaleString()} ${blocked.combined ? 'combined blocks and connections' : 'block'} limit for your plan.`);
        return undefined;
      }
      const change = changeRecord(before, draft);
      if (!change.ops.length) return result;
      const entry = History.makeEntry(history, label, before, change);
      if (entry) History.push(history, entry);
      draft.project.updatedAt = Date.now();
      index(draft);
      set({ graph: draft, ...reconcileEphemeral(draft), rev: state.rev + 1, positionsRev: state.positionsRev + (change.kinds.includes('positions') ? 1 : 0), dirty: true, lastChange: { label, kinds: change.kinds, ...(meta || {}) } });
      return result;
    },
    /** Metadata preference writes (3D sliders, colours) — persisted, but no undo entry. */
    patchMetadata(fn) {
      if (!state.graph) return;
      const graph = { ...state.graph, metadata: clone(state.graph.metadata) };
      fn(graph.metadata);
      graph.project = { ...graph.project, updatedAt: Date.now() };
      liveIndexes.set(graph, index(state.graph));
      set({ graph, rev: state.rev + 1, dirty: true, lastChange: { label: 'Preferences', kinds: ['metadata'] } });
    },

    /** A persisted change with NO undo entry — legacy `Canvas.ensurePositions(Store.graph)` +
     * `Store.persist()`, used only to give unplaced blocks a position. Making this undoable would
     * trap undo (undo restores NaN → the block is immediately re-placed). fn returns truthy if it
     * changed anything. */
    patchSilently(fn, kinds = ['positions']) {
      if (!state.graph) return false;
      const graph = clone(state.graph);
      if (!fn(graph)) return false;
      index(graph);
      set({ graph, rev: state.rev + 1, positionsRev: state.positionsRev + 1, dirty: true, lastChange: { label: 'Arrange', kinds, silent: true } });
      return true;
    },

    /* ---------- transactions: one undo entry per continuous interaction ---------- */
    beginTransaction() {
      if (tx || !state.graph) return;
      tx = { base: state.graph.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h })) };
    },
    /** Mutates positions/sizes in place during a drag/resize. Only x, y, w, h may change here. */
    updateTransient(fn) {
      if (!tx) store.beginTransaction();
      if (!tx) return;
      fn(index(state.graph).nodes);
      set({ positionsRev: state.positionsRev + 1, lastChange: { label: 'Move', kinds: ['positions'], transient: true } });
    },
    commitTransaction(label = 'Move', meta) {
      if (!tx) return false;
      const prev = new Map(tx.base.map((p) => [p.id, p]));
      tx = null;
      const ops = [];
      for (const n of state.graph.nodes) {
        const o = prev.get(n.id);
        if (!o) continue;
        if ((o.x || 0) !== (n.x || 0) || (o.y || 0) !== (n.y || 0) || (o.w || 0) !== (n.w || 0) || (o.h || 0) !== (n.h || 0)) {
          ops.push({ t: 'npos', id: n.id, x0: o.x, y0: o.y, w0: o.w, h0: o.h, x1: n.x, y1: n.y, w1: n.w, h1: n.h });
        }
      }
      if (!ops.length) return false;
      History.push(history, { label, kind: 'ops', ops, kinds: ['positions'] });
      // Swap to a new graph reference so persistence and memoized views see the committed state.
      const graph = clone(state.graph);
      graph.project.updatedAt = Date.now();
      index(graph);
      set({ graph, rev: state.rev + 1, positionsRev: state.positionsRev + 1, dirty: true, lastChange: { label, kinds: ['positions'], ...(meta || {}) } });
      return true;
    },
    cancelTransaction() {
      if (!tx) return;
      const prev = new Map(tx.base.map((p) => [p.id, p]));
      tx = null;
      for (const n of state.graph.nodes) { const o = prev.get(n.id); if (o) { n.x = o.x; n.y = o.y; n.w = o.w; n.h = o.h; } }
      set({ positionsRev: state.positionsRev + 1, lastChange: { label: 'Cancel', kinds: ['positions'], transient: true } });
    },
    inTransaction: () => !!tx,

    /* ---------- undo / redo (live mode only, like the legacy editor) ---------- */
    undo() { return step(History.undo, 'Undo', 'Undid'); },
    redo() { return step(History.redo, 'Redo', 'Redid'); },

    /* ---------- versions ---------- */
    saveVersion(name, description, auto = false) {
      if (!auto && limits.versionLimit != null && namedVersionCount(state.versions) >= limits.versionLimit) {
        notice('limit', `Named versions are limited to ${limits.versionLimit} on your plan.`, `You've used all ${limits.versionLimit} named versions on your plan.`);
        return null;
      }
      const r = addVersion(state.versions, state.headVersionId, state.graph, { name, description, auto });
      set({ versions: r.versions, headVersionId: r.headVersionId, dirty: true, lastChange: { label: auto ? 'Recovery snapshot' : 'Save version', kinds: ['versions'] } });
      return r.version;
    },
    /** Keeps an arbitrary graph (e.g. the losing side of a cloud conflict) as an automatic
     * recovery version without touching the live graph or undo history. */
    addRecoverySnapshot(graph, name) {
      const r = addVersion(state.versions, state.headVersionId, graph, { name, auto: true });
      set({ versions: r.versions, dirty: true, lastChange: { label: 'Recovery snapshot', kinds: ['versions'] } });
      return r.version;
    },
    /** Adds versions this project doesn't have yet (by id) — the other side's history after a
     * cloud conflict, so picking a side never drops a saved version. Kept in time order; named
     * versions past the plan's cap come in as automatic ones so the project stays saveable. */
    mergeVersions(incoming) {
      const have = new Set(state.versions.map((v) => v.id));
      const extra = (incoming || []).filter((v) => v && v.id && v.snapshot && !have.has(v.id));
      if (!extra.length) return 0;
      let named = namedVersionCount(state.versions);
      const cap = limits.versionLimit;
      const added = extra.map((v) => (!v.auto && cap != null && named++ >= cap ? { ...v, auto: true } : v));
      const versions = [...state.versions, ...added].sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
      set({ versions, dirty: true, lastChange: { label: 'Merge versions', kinds: ['versions'] } });
      return added.length;
    },
    restoreVersion(versionId) {
      const v = state.versions.find((x) => x.id === versionId);
      if (!v || !v.snapshot) { notice('error', 'That version has no saved snapshot to restore.'); return false; }
      store.saveVersion(`Before restoring ${v.name}`, '', true);
      const keepProject = clone(state.graph.project);
      store.commit(`Restore ${v.name}`, (g) => { const s = clone(v.snapshot); Object.keys(g).forEach((k) => delete g[k]); Object.assign(g, s); g.project = keepProject; });
      set({ headVersionId: v.id });
      return true;
    },

    /* ---------- ephemeral state ---------- */
    /** mode: 'replace' | 'add' | 'toggle'. Selecting blocks or connections clears a selected group. */
    select(nodes = [], edges = [], mode = 'replace') {
      let n = new Set(nodes), e = new Set(edges);
      if (mode === 'add' || mode === 'toggle') {
        n = new Set(state.selection.nodes); e = new Set(state.selection.edges);
        for (const id of nodes) (mode === 'toggle' && n.has(id)) ? n.delete(id) : n.add(id);
        for (const id of edges) (mode === 'toggle' && e.has(id)) ? e.delete(id) : e.add(id);
      }
      set({ selection: { nodes: n, edges: e, group: null } });
    },
    selectGroup(groupId) { set({ selection: { nodes: new Set(), edges: new Set(), group: groupId || null } }); },
    clearSelection() { const s = state.selection; if (s.nodes.size || s.edges.size || s.group) set({ selection: emptySelection() }); },
    setViewport(vp) {
      const viewport = { ...state.viewport, ...vp };
      const key = state.context.activeModuleId || 'root';
      set({ viewport, viewports: { ...state.viewports, [key]: { x: viewport.x, y: viewport.y, k: viewport.zoom } } });
    },
    /** Persisted view state that isn't a 2D viewport (legacy `Store.viewports.__view3d` + persist):
     * saved with the record, no undo entry. */
    saveViewState(key, value) {
      set({ viewports: { ...state.viewports, [key]: value }, rev: state.rev + 1, dirty: true });
    },
    /** Enter a module (null = root). Viewports are remembered per context, as in the legacy editor. */
    setContext(activeModuleId) {
      const id = activeModuleId || null;
      if (id && !index(state.graph).modules.has(id)) return;
      const saved = state.viewports[id || 'root'];
      set({ context: { activeModuleId: id }, selection: emptySelection(), ...(saved ? { viewport: { x: saved.x, y: saved.y, zoom: saved.k } } : {}) });
    },
    setEditorMode(editorMode, extra = {}) { set({ editorMode, ...extra }); }
  };

  function step(fn, verb, past) {
    if (state.editorMode !== 'live' || !state.graph) return false;
    if (tx) store.commitTransaction('Move');
    const r = fn(history, state.graph);
    if (!r) return false;
    r.graph.project.updatedAt = Date.now();
    index(r.graph);
    set({ graph: r.graph, ...reconcileEphemeral(r.graph), rev: state.rev + 1, positionsRev: state.positionsRev + 1, dirty: true, lastChange: { label: `${verb} ${r.entry.label}`, kinds: r.entry.kinds || ['structure', 'positions'], history: true } });
    notice('ok', `${past} ${r.entry.label.toLowerCase()}`);
    return true;
  }

  return store;
}

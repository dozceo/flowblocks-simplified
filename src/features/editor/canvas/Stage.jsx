import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useEditor, tween, reduceMotion, MOD } from '../EditorContext.js';
import { useEditorStore } from '../state/useEditorStore.js';
import { Settings, useSettings, typographyKey } from '../settings.js';
import { createSizer, titleFont } from '../../../core/graph/geometry.js';
import { measure } from './measure.js';
import { EXAMPLE, isNodeLocked, modulePath, parseMermaid, runLayout, visibleModel, index as gIndex } from '../../../core/graph/index.js';
import { createLayoutJob } from '../../../core/graph/layout/index.js';
import { buildStageModel, lodLevel } from './stageModel.js';
import { applyDragRepulsion, buildDragRepulsion, computeDeclutter } from './magnet.js';
import { zoomAt as zoomToward } from './viewport.js';
import NodeBlock from './NodeBlock.jsx';
import Icon from '../Icon.jsx';
import View3DLayer, { useView3D } from '../view3d/View3DLayer.jsx';
import FeatureBoundary from '../FeatureBoundary.jsx';

const EMPTY_MAP = new Map();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const STAGE_BLOCKERS = '.crumbs, .zoom-ctl, .minimap, .mode-banner, .empty-card, .ctx-bar, .ai-dock, .ghost-input, .rename-input, .edit-mode-pill';
const MARKER_STATES = { def: 'var(--edge)', sel: 'var(--accent)', added: 'var(--green)', removed: 'var(--red)', modified: 'var(--orange)' };
let layoutJob = null;

/**
 * The 2D stage — the legacy editor's #stage, rebuilt in React with the same DOM, classes and
 * behaviour: grid, bulk LOD layer, world (frames, SVG edges, blocks, labels), screen-space overlay
 * (context bar, hover card, marquee), module crumbs, mode banners, zoom/font control, minimap,
 * empty state, and the AI dock (children). Gestures are ported from Canvas.onDown/onMove/onUp:
 * pan, 8-point resize, connect from "+" handles, reconnect knobs, block/frame drag with live
 * magnetic repulsion, marquee. Every graph change still goes through the store's commit or
 * transaction API — one undo entry per drag/resize/layout, exactly like Store.begin/end.
 */
const Stage = forwardRef(function Stage({ children }, ref) {
  const { store, actions, ui } = useEditor();
  useSettings();
  const v3d = useView3D(ui.v3d);
  const S = useEditorStore(store, useCallback((s) => ({
    graph: s.graph, rev: s.rev, positionsRev: s.positionsRev, selection: s.selection, ctx: s.context.activeModuleId,
    vp: s.viewport, mode: s.editorMode, proposal: s.proposal, preview: s.preview, compare: s.compare, lastChange: s.lastChange
  }), []));
  const stageRef = useRef(null), worldRef = useRef(null), svgRef = useRef(null), bulkRef = useRef(null), miniRef = useRef(null);
  const [fontFamily, setFontFamily] = useState('');
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [routes, setRoutes] = useState(EMPTY_MAP);
  const [gv, setGv] = useState(null);            // transient gesture visuals
  const [hover, setHover] = useState(null);      // {kind, id, left, top, show}
  const [renaming, setRenaming] = useState(null);
  const [ghost, setGhost] = useState(null);      // quick-add input {fromId, x, y}
  const [pulseId, setPulseId] = useState(null);
  const [enterMap, setEnterMap] = useState(null);
  const [ctxAnim, setCtxAnim] = useState('');
  const [layoutBusy, setLayoutBusy] = useState(null);
  const [spaceDown, setSpaceDown] = useState(false);

  /* ---------- display model (legacy Canvas.display) ---------- */
  const readonly = S.mode !== 'live';
  const display = S.mode === 'preview' && S.preview ? { g: S.preview.graph, status: EMPTY_MAP }
    : S.mode === 'proposal' && S.proposal?.union ? { g: S.proposal.union, status: S.proposal.status }
      : S.mode === 'compare' && S.compare ? { g: S.compare.union, status: S.compare.status }
        : { g: S.graph, status: EMPTY_MAP };
  const g = display.g;
  const tKey = typographyKey();
  const sizer = useMemo(() => createSizer({
    measure, fontSize: Number(Settings.get('canvasFontSize')) || 13, align: Settings.get('canvasFontAlign') || 'auto',
    boxFit: Settings.get('canvasBoxFit') || 'normal', fontFamily: fontFamily || 'system-ui, sans-serif'
  }), [tKey, fontFamily]); // eslint-disable-line react-hooks/exhaustive-deps
  const model = useMemo(() => (g ? buildStageModel({ g, ctx: S.ctx, sizer, routes, boardStyle: Settings.get('arrowStyle') }) : null),
    [g, S.ctx, sizer, routes, S.positionsRev, S.rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const vp = S.vp;
  const k = vp.zoom;
  const lod = model ? lodLevel(k, model.pos.size) : 'detail';

  // Latest values for native event handlers (attached once).
  const L = useRef({});
  L.current = { model, vp, sel: S.selection, readonly, ctx: S.ctx, graph: S.graph, display, sizer, mode: S.mode };

  useLayoutEffect(() => {
    if (stageRef.current) setFontFamily(getComputedStyle(stageRef.current).fontFamily);
    const el = stageRef.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); setSize({ w: r.width, h: r.height }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Give every unplaced block a position (legacy onStore → Canvas.ensurePositions), outside undo.
  useEffect(() => { if (S.graph && S.mode === 'live') actions.ensurePositions(sizer); }, [S.graph, S.mode, sizer]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { ui.registerSizer(() => L.current.sizer); }, [ui]);

  /* ---------- coordinates & viewport ---------- */
  const rectOf = () => stageRef.current.getBoundingClientRect();
  const toWorld = (cx, cy) => { const r = rectOf(); const v = L.current.vp; return { x: (cx - r.left - v.x) / v.zoom, y: (cy - r.top - v.y) / v.zoom }; };
  const toScreen = (x, y) => { const v = L.current.vp; return { x: x * v.zoom + v.x, y: y * v.zoom + v.y }; };
  const vpTween = useRef(null);
  const setVp = useCallback((target, animate) => {
    if (vpTween.current) vpTween.current();
    if (!animate) { store.setViewport(target); return; }
    const from = { ...L.current.vp };
    vpTween.current = tween(300, (t) => store.setViewport({ x: from.x + (target.x - from.x) * t, y: from.y + (target.y - from.y) * t, zoom: from.zoom + (target.zoom - from.zoom) * t }));
  }, [store]);
  const zoomAt = useCallback((factor, sx, sy) => {
    const v = L.current.vp; const nk = clamp(v.zoom * factor, 0.12, 2.5); const f = nk / v.zoom;
    store.setViewport({ x: sx - (sx - v.x) * f, y: sy - (sy - v.y) * f, zoom: nk });
  }, [store]);
  const fit = useCallback((animate, ids) => {
    const m = L.current.model; if (!m || !stageRef.current) return;
    const rs = ids ? ids.map((id) => m.pos.get(id)).filter(Boolean) : [...m.pos.values()];
    const fr = ids ? [] : m.frames.map((f) => ({ x: f.rect.x + f.rect.w / 2, y: f.rect.y + f.rect.h / 2, w: f.rect.w, h: f.rect.h }));
    const all = [...rs, ...fr];
    const { width: sw, height: sh } = rectOf();
    if (!all.length) { setVp({ x: sw / 2, y: sh / 2, zoom: 1 }, animate); return; }
    const x1 = Math.min(...all.map((r) => r.x - r.w / 2)), y1 = Math.min(...all.map((r) => r.y - r.h / 2));
    const x2 = Math.max(...all.map((r) => r.x + r.w / 2)), y2 = Math.max(...all.map((r) => r.y + r.h / 2));
    const padB = 150, pad = 70, n = rs.length;
    const minK = n <= 60 ? 0.42 : n <= 200 ? 0.28 : n <= 800 ? 0.16 : 0.08;
    const nk = clamp(Math.min((sw - pad * 2) / (x2 - x1 || 1), (sh - pad - padB) / (y2 - y1 || 1)), minK, ids ? 1.25 : 1.1);
    setVp({ x: sw / 2 - ((x1 + x2) / 2) * nk, y: (sh - padB + pad) / 2 - ((y1 + y2) / 2) * nk, zoom: nk }, animate);
  }, [setVp]);
  const centerOn = useCallback((id, animate) => {
    const r = L.current.model?.pos.get(id); if (!r) return;
    const nk = Math.max(L.current.vp.zoom, 0.9); const sr = rectOf();
    setVp({ x: sr.width / 2 - r.x * nk, y: (sr.height - 120) / 2 - r.y * nk, zoom: nk }, animate);
  }, [setVp]);

  /* ---------- module navigation (legacy goTo / reveal) ---------- */
  const pending = useRef([]); // actions to run after the next render (fit/center after a context switch)
  const goTo = useCallback((moduleId, opts) => {
    const cur = L.current.ctx;
    if ((moduleId || null) === cur) return;
    const gg = L.current.graph;
    const deeper = moduleId && (!cur || modulePath(gg, moduleId).some((m) => m.id === cur));
    const saved = store.getState().viewports[moduleId || 'root'];
    store.setContext(moduleId || null);
    if (!saved || (opts && opts.fit)) pending.current.push(() => fit(false));
    setCtxAnim(deeper ? 'ctx-in' : 'ctx-out');
    setTimeout(() => setCtxAnim(''), 420);
  }, [store, fit]);
  const reveal = useCallback((nodeId) => {
    const gg = store.getState().graph; const n = gg.nodes.find((x) => x.id === nodeId); if (!n) return;
    if (store.getState().editorMode !== 'live') actions.exitMode();
    const vmHere = visibleModel(gg, store.getState().context.activeModuleId);
    if (vmHere.rep.get(nodeId) !== nodeId) goTo(n.parent || null);
    store.select([nodeId]);
    pending.current.push(() => requestAnimationFrame(() => { centerOn(nodeId, true); setTimeout(() => { setPulseId(nodeId); setTimeout(() => setPulseId(null), 2500); }, 280); }));
    // after the 3D layer has re-synced this render (its passive effect), fly the 3D camera there too
    pending.current.push(() => setTimeout(() => { if (v3d.on) v3d.flyTo(nodeId); }, 0));
  }, [store, actions, goTo, centerOn, v3d]);
  useLayoutEffect(() => { const q = pending.current; pending.current = []; q.forEach((fn) => fn()); });

  // First paint of a project: restore its saved root viewport or fit.
  const fittedFor = useRef(null);
  useLayoutEffect(() => {
    if (!S.graph || fittedFor.current === S.graph.project.id || !size.w) return;
    fittedFor.current = S.graph.project.id;
    setRoutes(EMPTY_MAP);
    const saved = store.getState().viewports.root;
    if (!saved) requestAnimationFrame(() => fit(false));
  }, [S.graph, size.w]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- enter animations (legacy staggerNext / animateNew) ---------- */
  const seen = useRef({ project: null, ctx: undefined, ids: new Set() });
  useEffect(() => {
    if (!model || !S.graph) return undefined;
    const ids = model.vm.visible;
    const sn = seen.current;
    let map = null;
    if (sn.project !== S.graph.project.id) {
      const order = [...ids].sort((a, b) => (model.pos.get(a)?.x || 0) - (model.pos.get(b)?.x || 0));
      map = new Map(order.map((id, i) => [id, Math.min(320, i * 14)]));
    } else if (sn.ctx === S.ctx && S.lastChange && S.lastChange.source !== 'drag' && !S.lastChange.transient) {
      const fresh = [...ids].filter((id) => !sn.ids.has(id));
      if (fresh.length && fresh.length < 60) map = new Map(fresh.map((id) => [id, 0]));
    }
    seen.current = { project: S.graph.project.id, ctx: S.ctx, ids: new Set(ids) };
    if (!map || reduceMotion()) return undefined;
    setEnterMap(map);
    const t = setTimeout(() => setEnterMap(null), 700);
    return () => clearTimeout(t);
  }, [model]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- layout & declutter (animated, one undo entry each) ---------- */
  const layoutRev = useRef(0);
  const layoutCancel = useRef(null);
  const animatePositions = useCallback((target, label, ms, done) => {
    const st = store.getState(); const idx = gIndex(st.graph);
    const movers = [...target.keys()].filter((id) => idx.nodes.has(id));
    const from = new Map(movers.map((id) => { const n = idx.nodes.get(id); return [id, { x: n.x, y: n.y }]; }));
    store.beginTransaction();
    if (layoutCancel.current) layoutCancel.current();
    layoutCancel.current = tween(movers.length > 800 ? 0 : ms, (t) => {
      store.updateTransient((nodes) => { for (const id of movers) { const n = nodes.get(id), a = from.get(id), b = target.get(id); if (n) { n.x = Math.round(a.x + (b.x - a.x) * t); n.y = Math.round(a.y + (b.y - a.y) * t); } } });
    }, () => { layoutCancel.current = null; store.commitTransaction(label); if (done) done(); });
  }, [store]);
  const autoLayout = useCallback((dir, opts) => {
    if (store.getState().editorMode !== 'live') return;
    const o = opts || {};
    if (dir && dir !== store.getState().graph.board.direction) actions.setDirection(dir);
    const G = store.getState().graph; const idx = gIndex(G); const ctx = store.getState().context.activeModuleId;
    const vm = visibleModel(G, ctx);
    const sel = store.getState().selection;
    let ids = o.scope === 'selection' && sel.nodes.size ? [...sel.nodes] : o.scope === 'project' ? G.nodes.map((n) => n.id) : [...vm.visible];
    if (!ids.length) return;
    const idSet = new Set(ids);
    const kc = (id) => { const m = idx.moduleByNode.get(id); return m ? (idx.children.get(m.id) || []).length : 0; };
    const nodes = ids.map((id) => { const n = idx.nodes.get(id); return n ? { id, owner: n.owner, type: n.type, status: n.status, ...L.current.sizer(n, idx.moduleByNode.has(id), kc(id)) } : null; }).filter(Boolean);
    const edges = (o.scope === 'project' ? G.edges : vm.edges).filter((e) => idSet.has(e.source) && idSet.has(e.target));
    const algorithm = o.algorithm || 'smart';
    const rankGap = o.spacing === 'compact' ? 72 : o.spacing === 'roomy' ? 140 : (vm.frames.length ? 120 : 96);
    const nodeGap = o.spacing === 'compact' ? 24 : o.spacing === 'roomy' ? 64 : (vm.frames.length ? 48 : 36);
    const jobOpts = { rankGap, nodeGap, groups: G.groups, laneField: o.laneField, centerId: o.centerId || (sel.nodes.size === 1 ? [...sel.nodes][0] : null) };
    const rev = ++layoutRev.current; const storeRev = store.getState().rev;
    setLayoutBusy(`Layout · ${algorithm}…`);
    const apply = (absT, rts) => {
      if (rev !== layoutRev.current || store.getState().rev !== storeRev) return;
      setRoutes(rts || EMPTY_MAP);
      const modTargets = new Map();
      const depth = (m) => modulePath(G, m).length;
      for (const f of vm.frames.slice().sort((a, b) => depth(a.moduleId) - depth(b.moduleId))) {
        const ps = f.members.map((id) => absT.get(id)).filter(Boolean); if (!ps.length) continue;
        modTargets.set(f.nodeId, { x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length });
      }
      const absOfParent = (pid) => { if (!pid || pid === ctx) return { x: 0, y: 0 }; const m = idx.modules.get(pid); const t = modTargets.get(m.nodeId); if (t) return t; const mn = idx.nodes.get(m.nodeId); const off = absOfParent(mn.parent); return { x: off.x + mn.x, y: off.y + mn.y }; };
      const target = new Map();
      for (const [nid, t] of modTargets) { const n = idx.nodes.get(nid); const off = absOfParent(n.parent); target.set(nid, { x: t.x - off.x, y: t.y - off.y }); }
      for (const id of ids) { const n = idx.nodes.get(id), p = absT.get(id); if (!n || !p) continue; const off = absOfParent(n.parent); target.set(id, { x: Math.round(p.x - off.x), y: Math.round(p.y - off.y) }); }
      animatePositions(target, algorithm === 'smart' ? 'Auto layout' : `Layout · ${algorithm}`, 420, () => { setLayoutBusy(null); fit(true); });
    };
    const runLocal = () => {
      try { const lay = runLayout(algorithm, nodes, edges, G.board.direction, jobOpts); apply(new Map(lay), lay.routes || EMPTY_MAP); }
      catch { setLayoutBusy(null); ui.toast('Layout failed.', 'error'); }
    };
    if (nodes.length < 80) { runLocal(); return; }
    if (!layoutJob) layoutJob = createLayoutJob();
    layoutJob.run({ rev, algorithm, nodes, edges, dir: G.board.direction, opts: jobOpts }).then((msg) => {
      if (!msg || msg.stale || msg.cancelled || rev !== layoutRev.current) { setLayoutBusy(null); return; }
      if (!msg.ok) { runLocal(); return; }
      apply(new Map(msg.positions), new Map(msg.routes || []));
    }).catch(runLocal);
  }, [store, actions, ui, animatePositions, fit]);
  const cancelLayout = useCallback(() => {
    layoutRev.current++;
    if (layoutJob) layoutJob.cancelAll();
    if (layoutCancel.current) { layoutCancel.current(); layoutCancel.current = null; store.cancelTransaction(); }
    setLayoutBusy(null); ui.toast('Layout cancelled');
  }, [store, ui]);
  const declutter = useCallback((ids) => {
    const st = store.getState(); const m = L.current.model;
    if (st.editorMode !== 'live' || !m) return;
    const { target, message } = computeDeclutter({ G: st.graph, idx: m.idx, vm: m.vm, pos: m.pos, ctx: st.context.activeModuleId, ids, selNodes: st.selection.nodes, selGroup: st.selection.group, off: m.off });
    if (message) { ui.toast(message, 'info'); return; }
    if (!target.size) return;
    setGv({ repelling: new Set(target.keys()) });
    animatePositions(target, 'Declutter overlapping blocks', 380, () => { setGv(null); ui.toast('Decluttered overlapping blocks', 'ok'); });
  }, [store, ui, animatePositions]);

  /* ---------- editing entry points used by keyboard, ctx bar, palette ---------- */
  const addBlockAt = useCallback((w, rename, label) => {
    const id = actions.createNode({ x: w.x, y: w.y, label: label || 'New block' });
    if (id && rename) requestAnimationFrame(() => setRenaming(id));
    return id;
  }, [actions]);
  const addBlockCenter = useCallback(() => {
    const r = rectOf();
    addBlockAt(toWorld(r.left + r.width / 2, r.top + r.height / 2 - 60), true);
  }, [addBlockAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const quickAdd = useCallback((fromId, side) => {
    const m = L.current.model; const r = m?.pos.get(fromId); if (!r) return;
    const dir = store.getState().graph.board.direction;
    const s = side || (['TB', 'BT'].includes(dir) ? (dir === 'TB' ? 'b' : 't') : (dir === 'RL' ? 'l' : 'r'));
    const gw = 190, gh = 44; let x = r.x, y = r.y;
    if (s === 'r') x = r.x + r.w / 2 + 90 + gw / 2; if (s === 'l') x = r.x - r.w / 2 - 90 - gw / 2;
    if (s === 'b') y = r.y + r.h / 2 + 70 + gh / 2; if (s === 't') y = r.y - r.h / 2 - 70 - gh / 2;
    const horizontal = s === 'r' || s === 'l';
    const busy = (px, py) => [...m.pos.values()].some((o) => Math.abs(o.x - px) < (o.w + gw) / 2 + 16 && Math.abs(o.y - py) < (o.h + gh) / 2 + 14);
    let guard = 0; while (busy(x, y) && guard++ < 30) { if (horizontal) y += gh + 30; else x += gw + 30; }
    if (store.getState().editorMode !== 'live') { ui.toast('Leave the preview to edit.', 'warn'); return; }
    setGhost({ fromId, x, y });
  }, [store, ui]);
  const startRename = useCallback((id) => { if (store.getState().editorMode !== 'live') { ui.toast('Leave the preview to edit.', 'warn'); return; } setRenaming(id); }, [store, ui]);

  useImperativeHandle(ref, () => ({
    fit, centerOn, goTo, reveal, autoLayout, cancelLayout, declutter, addBlockCenter, addBlockAt, quickAdd, startRename,
    zoomBy: (f) => { const r = rectOf(); zoomAt(f, r.width / 2, r.height / 2); },
    zoom100: () => setVp({ ...L.current.vp, zoom: 1 }, true),
    selectAll: () => { const m = L.current.model; if (m) store.select([...m.pos.keys()]); },
    focus: () => stageRef.current?.focus({ preventScroll: true }),
    visibleIds: () => new Set(L.current.model ? L.current.model.pos.keys() : []),
    selectEdge: (id) => store.select([], [id]),
    isVisible: (id) => !!L.current.model?.pos.has(id),
    model: () => L.current.model,
    fontFamily: () => fontFamily,
    markDraw: (id) => { pendingDraw.current.add(id); }
  }), [fit, centerOn, goTo, reveal, autoLayout, cancelLayout, declutter, addBlockCenter, addBlockAt, quickAdd, startRename, zoomAt, setVp, store, fontFamily]);

  /* ---------- hover card (legacy scheduleHover / showHover / probeHover) ---------- */
  const hoverT = useRef({ timer: 0, pending: null, tip: null });
  const hideHover = useCallback(() => { const h = hoverT.current; clearTimeout(h.timer); h.timer = 0; h.pending = null; h.tip = null; setHover(null); }, []);
  const placeHover = (cx, cy) => { const sr = rectOf(); const x = cx - sr.left, y = cy - sr.top; let left = x + 16, top = y + 18; if (left + 240 > sr.width - 10) left = x - 240 - 12; if (top + 110 > sr.height - 10) top = y - 110 - 12; return { left: Math.max(8, left), top: Math.max(8, top) }; };
  const scheduleHover = useCallback((kind, id, cx, cy) => {
    const h = hoverT.current;
    if (gRef.current && gRef.current.kind !== 'none') { hideHover(); return; }
    if (!kind || !id) { clearTimeout(h.timer); h.timer = setTimeout(hideHover, 90); return; }
    if (h.tip && h.tip.kind === kind && h.tip.id === id) { setHover((cur) => (cur ? { ...cur, ...placeHover(cx, cy) } : cur)); return; }
    clearTimeout(h.timer);
    h.pending = { kind, id, cx, cy };
    h.timer = setTimeout(() => { const p = h.pending; h.pending = null; h.timer = 0; if (!p) return; h.tip = { kind: p.kind, id: p.id }; setHover({ kind: p.kind, id: p.id, ...placeHover(p.cx, p.cy), show: false }); requestAnimationFrame(() => setHover((cur) => (cur && cur.id === p.id ? { ...cur, show: true } : cur))); }, 180);
  }, [hideHover]); // eslint-disable-line react-hooks/exhaustive-deps
  const nodeAt = (wx, wy, inflate, exclude) => {
    const m = L.current.model; if (!m) return null;
    const i = inflate || 0; let best = null, bd = Infinity;
    for (const id of m.spatial.query(wx - 80 - i, wy - 80 - i, wx + 80 + i, wy + 80 + i)) {
      if (id === exclude) continue;
      const r = m.pos.get(id); if (!r) continue;
      if (Math.abs(wx - r.x) <= r.w / 2 + i && Math.abs(wy - r.y) <= r.h / 2 + i) { const d = Math.hypot(wx - r.x, wy - r.y); if (d < bd) { bd = d; best = id; } }
    }
    return best;
  };
  const edgeAt = (wx, wy) => {
    const m = L.current.model; if (!m) return null;
    const tol = 16 / Math.max(0.2, L.current.vp.zoom || 1); let best = null, bd = tol;
    for (const rec of m.edges) {
      const { a, b } = rec; const dx = b.x - a.x, dy = b.y - a.y; const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((wx - a.x) * dx + (wy - a.y) * dy) / len2)) : 0;
      const d = Math.hypot(wx - (a.x + dx * t), wy - (a.y + dy * t));
      if (d < bd) { bd = d; best = rec; }
    }
    return best;
  };
  const probeHover = (e) => {
    if (L.current.readonly) { hideHover(); return; }
    const t = e.target;
    if (!stageRef.current || !stageRef.current.contains(t)) { scheduleHover(null); return; }
    if (t.closest && t.closest('.crumbs, .zoom-ctl, .minimap, .mode-banner, .ctx-bar, .h-plus, .h-resize, .rename-input, .ghost-input, .port, .ai-dock, .empty-card')) { scheduleHover(null); return; }
    const edgeEl = t.closest && (t.closest('.e-hit') || t.closest('.e-label') || t.closest('g.e'));
    if (edgeEl) { const eid = edgeEl.dataset.edge || edgeEl.closest('[data-edge]')?.dataset.edge; if (eid) { scheduleHover('edge', eid, e.clientX, e.clientY); return; } }
    const blk = t.closest && t.closest('.blk');
    if (blk && blk.dataset.id) { scheduleHover('node', blk.dataset.id, e.clientX, e.clientY); return; }
    const w = toWorld(e.clientX, e.clientY);
    const nid = nodeAt(w.x, w.y, 4);
    if (nid) { scheduleHover('node', nid, e.clientX, e.clientY); return; }
    const er = edgeAt(w.x, w.y);
    if (er) { scheduleHover('edge', er.de.edgeId, e.clientX, e.clientY); return; }
    scheduleHover(null);
  };

  /* ---------- gestures (legacy onDown / onMove / onUp) ---------- */
  const gRef = useRef(null);
  const moveRaf = useRef(0), pendingMove = useRef(null);
  const pendingDraw = useRef(new Set());

  const onDown = (e) => {
    hideHover();
    if (e.button === 2) return;
    const t = e.target;
    if (t.closest(STAGE_BLOCKERS)) return;
    const { model: m, readonly: ro, sel } = L.current; if (!m) return;
    const w = toWorld(e.clientX, e.clientY);
    const start = { cx: e.clientX, cy: e.clientY, w };
    if (e.button === 1 || spaceRef.current) { e.preventDefault(); gRef.current = { kind: 'pan', start, vp: { ...L.current.vp } }; setGv({ kind: 'pan' }); return; }
    const port = t.closest('.port');
    if (port) { e.preventDefault(); reveal(port.dataset.port); return; }
    const resizer = t.closest('.h-resize'), plus = t.closest('.h-plus');
    let blkId = t.closest('.blk')?.dataset.id || null;
    if (!blkId && !resizer && !plus && !t.closest('.port, .knob, [data-frame-head], .e-hit, .e-label')) blkId = nodeAt(w.x, w.y, 6);
    const G = store.getState().graph;
    if (resizer && blkId && !ro) {
      e.preventDefault(); e.stopPropagation();
      const n = m.idx.nodes.get(blkId), p = m.pos.get(blkId);
      if (n && p && isNodeLocked(G, blkId)) { ui.toast('This block is inside a locked module.'); return; }
      if (n && p) {
        if (!sel.nodes.has(blkId)) store.select([blkId]);
        gRef.current = { kind: 'resize', start, id: blkId, dir: resizer.dataset.resize || 'se', origW: p.w, origH: p.h, origX: n.x || 0, origY: n.y || 0, parent: n.parent, moved: false };
      }
      return;
    }
    if (plus && blkId && !ro) { e.preventDefault(); e.stopPropagation(); gRef.current = { kind: 'connect', start, from: blkId, side: plus.dataset.side, moved: false }; return; }
    const knob = t.closest('.knob');
    if (knob && !ro) { e.preventDefault(); gRef.current = { kind: 'reconnect', start, edge: knob.dataset.edge, end: knob.dataset.knob, moved: false }; return; }
    if (blkId) {
      if (t.closest('[data-act="enter"]')) { e.preventDefault(); const mod = m.idx.moduleByNode.get(blkId); if (mod) goTo(mod.id); return; }
      e.preventDefault();
      if (e.shiftKey || e.metaKey || e.ctrlKey) { store.select([blkId], [], 'toggle'); gRef.current = { kind: 'none' }; return; }
      if (!sel.nodes.has(blkId)) store.select([blkId]);
      if (ro) { gRef.current = { kind: 'none' }; return; }
      if (isNodeLocked(G, blkId)) { gRef.current = { kind: 'none' }; ui.toast('This block is inside a locked module.'); return; }
      const ids = sel.nodes.has(blkId) ? [...sel.nodes] : [blkId];
      startDrag(ids, start, false);
      return;
    }
    const fh = t.closest('[data-frame-head]');
    if (fh) {
      const [kind, id] = fh.dataset.frameHead.split(':');
      if (t.closest('[data-act="collapse"]')) { if (!ro) actions.setModuleCollapsed(id, true); return; }
      if (t.closest('[data-act="enter"]')) { goTo(id); return; }
      if (t.closest('[data-act="focus"]')) { const f = m.frames.find((x) => x.id === id); if (f) fit(true, f.members); return; }
      if (t.closest('[data-act="to-module"]')) { if (!ro) actions.convertGroupToModule(id); return; }
      e.preventDefault();
      let ids;
      if (kind === 'm') { const mod = m.idx.modules.get(id); store.select([mod.nodeId]); ids = [mod.nodeId]; }
      else { const gr = G.groups.find((x) => x.id === id); store.selectGroup(id); ids = gr ? gr.nodeIds.filter((nid) => m.idx.nodes.has(nid)) : []; }
      if (ro) return;
      if (kind === 'm' && isNodeLocked(G, m.idx.modules.get(id)?.nodeId)) { ui.toast('This module is locked.'); return; }
      startDrag(ids, start, true);
      return;
    }
    const edgeHit = t.closest('.e-hit, .e-label');
    if (edgeHit) { e.preventDefault(); store.select([], [edgeHit.dataset.edge], e.shiftKey ? 'toggle' : 'replace'); gRef.current = { kind: 'none' }; return; }
    if (t === stageRef.current || t.closest('#world') || t.classList.contains('grid-bg') || t.classList.contains('overlay')) {
      e.preventDefault();
      stageRef.current.focus({ preventScroll: true });
      gRef.current = { kind: 'marquee', start, additive: e.shiftKey, base: new Set(sel.nodes), moved: false };
    }
  };
  const startDrag = (ids, start, frame) => {
    const m = L.current.model;
    const movers = ids.filter((id) => m.idx.nodes.has(id));
    const origin = new Map(movers.map((id) => { const n = m.idx.nodes.get(id); return [id, { x: n.x, y: n.y }]; }));
    const moverIds = new Set(movers);
    const magnetic = Settings.get('magneticRepulsion') !== false;
    const rep = magnetic ? buildDragRepulsion({ idx: m.idx, vm: m.vm, pos: m.pos, spatial: m.spatial, moverIds, off: m.off }) : null;
    gRef.current = { kind: 'drag', start, movers, moverIds, origin, rep, frame, moved: false };
  };

  const onMove = (e) => {
    const gs = gRef.current; if (!gs || gs.kind === 'none') return;
    const dxs = e.clientX - gs.start.cx, dys = e.clientY - gs.start.cy;
    if (!gs.moved && Math.hypot(dxs, dys) < 4) return;
    const first = !gs.moved; gs.moved = true;
    const w = toWorld(e.clientX, e.clientY);
    const m = L.current.model;
    if (gs.kind === 'pan') { store.setViewport({ ...gs.vp, x: gs.vp.x + dxs, y: gs.vp.y + dys }); return; }
    if (gs.kind === 'resize') {
      if (first) store.beginTransaction();
      const dx = w.x - gs.start.w.x, dy = w.y - gs.start.w.y;
      const oL = gs.origX - gs.origW / 2, oR = gs.origX + gs.origW / 2, oT = gs.origY - gs.origH / 2, oB = gs.origY + gs.origH / 2;
      let left = oL, right = oR, top = oT, bottom = oB;
      if (gs.dir.includes('e')) right = Math.max(oL + 60, oR + dx); else if (gs.dir.includes('w')) left = Math.min(oR - 60, oL + dx);
      if (gs.dir.includes('s')) bottom = Math.max(oT + 36, oB + dy); else if (gs.dir.includes('n')) top = Math.min(oB - 36, oT + dy);
      let nw = Math.round(right - left), nh = Math.round(bottom - top);
      if (e.shiftKey && gs.dir.length === 2) {
        const sw = nw / gs.origW, shh = nh / gs.origH;
        const sc = Math.max(0.2, Math.abs(sw - 1) > Math.abs(shh - 1) ? sw : shh);
        nw = Math.round(gs.origW * sc); nh = Math.round(gs.origH * sc);
        if (gs.dir.includes('w')) left = oR - nw; else right = oL + nw;
        if (gs.dir.includes('n')) top = oB - nh; else bottom = oT + nh;
      }
      const cx = Math.round((left + right) / 2), cy = Math.round((top + bottom) / 2);
      store.updateTransient((nodes) => { const n = nodes.get(gs.id); if (n) { n.w = nw; n.h = nh; n.x = cx; n.y = cy; } });
      const o = m.off(gs.parent); const s = toScreen(cx + o.x, cy + o.y + nh / 2);
      setGv({ kind: 'resize', resizingId: gs.id, badge: { text: `${nw} × ${nh} px (${Math.round((nw / gs.origW) * 100)}%)`, left: s.x, top: s.y + 8 } });
      return;
    }
    if (gs.kind === 'drag') {
      if (first) store.beginTransaction();
      const dx = w.x - gs.start.w.x, dy = w.y - gs.start.w.y;
      store.updateTransient((nodes) => {
        for (const id of gs.movers) {
          const n = nodes.get(id), o = gs.origin.get(id); if (!n || !o) continue;
          n.x = Math.round(o.x + dx); n.y = Math.round(o.y + dy);
          const p = m.pos.get(id); if (p) { const off = m.off(n.parent); p.x = n.x + off.x; p.y = n.y + off.y; }
        }
        if (gs.rep) applyDragRepulsion(gs.rep, { movers: gs.movers, pos: m.pos, nodes });
      });
      setGv({ kind: 'drag', dragging: gs.moverIds, repelling: gs.rep ? new Set(gs.rep.displaced) : null, magnetic: !!gs.rep });
      autoPan(e);
      return;
    }
    if (gs.kind === 'marquee') {
      const r = rectOf();
      const a = toWorld(Math.min(gs.start.cx, e.clientX), Math.min(gs.start.cy, e.clientY));
      const b = toWorld(Math.max(gs.start.cx, e.clientX), Math.max(gs.start.cy, e.clientY));
      const hit = new Set(gs.additive ? gs.base : []);
      for (const [id, p] of m.pos) if (p.x + p.w / 2 >= a.x && p.x - p.w / 2 <= b.x && p.y + p.h / 2 >= a.y && p.y - p.h / 2 <= b.y) hit.add(id);
      store.select([...hit]);
      setGv({ kind: 'marquee', marquee: { left: Math.min(gs.start.cx, e.clientX) - r.left, top: Math.min(gs.start.cy, e.clientY) - r.top, width: Math.abs(dxs), height: Math.abs(dys) } });
      return;
    }
    if (gs.kind === 'connect' || gs.kind === 'reconnect') {
      let fromRect;
      if (gs.kind === 'connect') fromRect = m.pos.get(gs.from);
      else { const e0 = store.getState().graph.edges.find((x) => x.id === gs.edge); if (!e0) return; const fixed = gs.end === 'target' ? e0.source : e0.target; fromRect = m.pos.get(m.vm.rep.get(fixed) || fixed); gs.fixed = fixed; }
      if (!fromRect) return;
      const exclude = gs.kind === 'connect' ? gs.from : gs.fixed;
      const target = nodeAt(w.x, w.y, 26, exclude);
      gs.target = target;
      const pt = target ? m.pos.get(target) : { x: w.x, y: w.y, w: 2, h: 2 };
      const geo = gs.kind === 'reconnect' && gs.end === 'source' ? m.edgeGeom(pt, fromRect, 0) : m.edgeGeom(fromRect, pt, 0);
      setGv({ kind: gs.kind, exclude, target, tempD: geo.d, ghost: gs.kind === 'connect' && !target ? { x: w.x, y: w.y } : null });
      autoPan(e);
    }
  };
  const autoPan = (e) => {
    const r = rectOf(); const mg = 36; let vx = 0, vy = 0;
    if (e.clientX < r.left + mg) vx = 8; else if (e.clientX > r.right - mg) vx = -8;
    if (e.clientY < r.top + mg) vy = 8; else if (e.clientY > r.bottom - mg) vy = -8;
    if (vx || vy) { const v = L.current.vp; store.setViewport({ ...v, x: v.x + vx, y: v.y + vy }); }
  };
  const onUp = (e, cancelled) => {
    const gs = gRef.current; gRef.current = null;
    setGv(null);
    if (!gs) return;
    if (cancelled) { if ((gs.kind === 'drag' || gs.kind === 'resize') && gs.moved) store.cancelTransaction(); return; }
    const w = toWorld(e.clientX, e.clientY);
    if (gs.kind === 'resize') { if (gs.moved) store.commitTransaction('Resize block', { source: 'resize' }); return; }
    if (gs.kind === 'drag') {
      if (gs.moved) {
        const m = L.current.model; const kill = new Set();
        for (const id of gs.movers) { for (const ed of m.idx.outgoing.get(id) || []) kill.add(ed.id); for (const ed of m.idx.incoming.get(id) || []) kill.add(ed.id); }
        if (kill.size && routes.size) setRoutes((cur) => { const next = new Map(cur); for (const id of kill) next.delete(id); return next; });
        store.commitTransaction(gs.movers.length > 1 ? `Move ${gs.movers.length} blocks` : 'Move block', { source: 'drag' });
      }
      return;
    }
    if (gs.kind === 'marquee') { if (!gs.moved) store.clearSelection(); return; }
    if (gs.kind === 'connect') {
      if (!gs.moved) { quickAdd(gs.from, gs.side); return; }
      if (gs.target) { const id = actions.connect(gs.from, gs.target); if (id) pendingDraw.current.add(id); }
      else if (store.getState().editorMode === 'live') setGhost({ fromId: gs.from, x: w.x, y: w.y });
      return;
    }
    if (gs.kind === 'reconnect') {
      if (routes.has(gs.edge)) setRoutes((cur) => { const next = new Map(cur); next.delete(gs.edge); return next; });
      if (gs.moved && gs.target && actions.reconnect(gs.edge, gs.end, gs.target)) pendingDraw.current.add(gs.edge);
    }
  };

  const spaceRef = useRef(false);
  useEffect(() => {
    const st = stageRef.current;
    const typing = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    const kd = (e) => { if (e.key === ' ' && !e.repeat && !typing(e.target) && !document.querySelector('dialog[open]')) { spaceRef.current = true; setSpaceDown(true); e.preventDefault(); } };
    const ku = (e) => { if (e.key === ' ') { spaceRef.current = false; setSpaceDown(false); } };
    const blur = () => { spaceRef.current = false; setSpaceDown(false); };
    const down = (e) => onDown(e);
    const move = (e) => {
      if (!gRef.current || gRef.current.kind === 'none') { probeHover(e); return; }
      pendingMove.current = e;
      if (!moveRaf.current) moveRaf.current = requestAnimationFrame(() => { moveRaf.current = 0; const ev = pendingMove.current; pendingMove.current = null; if (ev) onMove(ev); });
    };
    const up = (e) => { if (moveRaf.current) { cancelAnimationFrame(moveRaf.current); moveRaf.current = 0; } if (pendingMove.current) { onMove(pendingMove.current); pendingMove.current = null; } onUp(e); };
    const cancel = (e) => { if (moveRaf.current) { cancelAnimationFrame(moveRaf.current); moveRaf.current = 0; } pendingMove.current = null; onUp(e, true); };
    const leave = (e) => { if (!e.relatedTarget || !st.contains(e.relatedTarget)) hideHover(); };
    let wheelPending = false, wdx = 0, wdy = 0, zf = 1, zx = 0, zy = 0, hasZ = false;
    const wheel = (e) => {
      if (e.target.closest('.minimap, .ai-dock')) return;
      e.preventDefault();
      if (e.altKey) {
        const blk = e.target.closest('.blk'); const sel = L.current.sel;
        const tid = blk ? blk.dataset.id : (sel.nodes.size ? [...sel.nodes][0] : null);
        if (tid) { if (blk && !sel.nodes.has(tid)) store.select([tid]); actions.scaleSelection(e.deltaY < 0 ? 1.08 : 0.92); return; }
      }
      const r = rectOf();
      if (e.ctrlKey || e.metaKey) { hasZ = true; zf *= Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0095)); zx = e.clientX - r.left; zy = e.clientY - r.top; }
      else { wdx += e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX; wdy += e.shiftKey && !e.deltaX ? 0 : e.deltaY; }
      if (!wheelPending) {
        wheelPending = true;
        requestAnimationFrame(() => {
          wheelPending = false;
          if (hasZ) { hideHover(); zoomAt(zf, zx, zy); zf = 1; hasZ = false; }
          if (wdx || wdy) { const v = L.current.vp; store.setViewport({ ...v, x: v.x - wdx, y: v.y - wdy }); wdx = 0; wdy = 0; }
        });
      }
    };
    const dbl = (e) => {
      if (L.current.readonly) return;
      const t = e.target;
      if (t.closest(STAGE_BLOCKERS + ', .port')) return;
      const blk = t.closest('.blk');
      if (blk) {
        const id = blk.dataset.id; const mod = L.current.model.idx.moduleByNode.get(id);
        if (mod && !t.closest('.blk-title')) goTo(mod.id); else startRename(id);
        return;
      }
      if (t.closest('.e-label')) { ui.focusInspectorField('edge-label'); return; }
      const fh = t.closest('[data-frame-head]');
      if (fh) { const [kind, id] = fh.dataset.frameHead.split(':'); if (kind === 'm') goTo(id); else ui.renameGroup(id); return; }
      addBlockAt(toWorld(e.clientX, e.clientY), true);
    };
    const key = (e) => {
      const blk = e.target.closest && e.target.closest('.blk');
      if (blk && (e.key === 'Enter' || e.key === ' ') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        if (!L.current.sel.nodes.has(blk.dataset.id)) store.select([blk.dataset.id], [], e.shiftKey ? 'add' : 'replace');
        else if (e.key === 'Enter') startRename(blk.dataset.id);
      }
    };
    const focusin = (e) => { const blk = e.target.closest && e.target.closest('.blk'); if (blk && !L.current.sel.nodes.has(blk.dataset.id) && !gRef.current) store.select([blk.dataset.id]); };
    st.addEventListener('pointerdown', down);
    st.addEventListener('pointerleave', leave);
    st.addEventListener('wheel', wheel, { passive: false });
    st.addEventListener('dblclick', dbl);
    st.addEventListener('keydown', key);
    st.addEventListener('focusin', focusin);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    return () => {
      st.removeEventListener('pointerdown', down); st.removeEventListener('pointerleave', leave); st.removeEventListener('wheel', wheel);
      st.removeEventListener('dblclick', dbl); st.removeEventListener('keydown', key); st.removeEventListener('focusin', focusin);
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', blur);
    };
  }); // re-bound each render so handlers see current closures; listeners are cheap

  /* ---------- draw-in animation for new connections ---------- */
  useLayoutEffect(() => {
    if (!pendingDraw.current.size || !svgRef.current) return;
    for (const id of [...pendingDraw.current]) {
      const path = svgRef.current.querySelector(`g.e[data-edge="${CSS.escape(id)}"] .e-path`);
      if (!path) continue;
      pendingDraw.current.delete(id);
      try { const len = path.getTotalLength(); path.style.setProperty('--len', len); path.classList.remove('draw'); void path.getBBox(); path.classList.add('draw'); setTimeout(() => path.classList.remove('draw'), 420); } catch { /* hidden */ }
    }
  });

  /* ---------- culling (legacy mountSet) ---------- */
  const mounted = useMemo(() => {
    if (!model) return [];
    const m = Math.max(180, 420 / k);
    const x1 = -vp.x / k - m, y1 = -vp.y / k - m, x2 = (-vp.x + size.w) / k + m, y2 = (-vp.y + size.h) / k + m;
    const want = new Set();
    if (lod !== 'overview') for (const id of model.spatial.query(x1, y1, x2, y2)) want.add(id);
    for (const id of S.selection.nodes) if (model.pos.has(id)) want.add(id);
    if (want.size > 420) {
      const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
      return [...want].sort((a, b) => { const pa = model.pos.get(a), pb = model.pos.get(b); return (Math.abs(pa.x - cx) + Math.abs(pa.y - cy)) - (Math.abs(pb.x - cx) + Math.abs(pb.y - cy)); }).slice(0, 420);
    }
    return [...want];
  }, [model, vp.x, vp.y, k, size.w, size.h, lod, S.selection]);
  const mountedSet = useMemo(() => new Set(mounted), [mounted]);
  const worldView = useMemo(() => { const m = Math.max(180, 420 / k); return { x1: -vp.x / k - m, y1: -vp.y / k - m, x2: (-vp.x + size.w) / k + m, y2: (-vp.y + size.h) / k + m }; }, [vp.x, vp.y, k, size.w, size.h]);
  const edgeOnScreen = (a, b) => Math.max(a.x, b.x) + 40 >= worldView.x1 && Math.min(a.x, b.x) - 40 <= worldView.x2 && Math.max(a.y, b.y) + 40 >= worldView.y1 && Math.min(a.y, b.y) - 40 <= worldView.y2;
  const svgEdges = model ? model.edges.filter(({ de, a, b }) => (S.selection.edges.has(de.edgeId) || (lod !== 'overview' && edgeOnScreen(a, b)))) : [];
  const svgEdgeIds = new Set(svgEdges.map((x) => x.de.id));

  /* ---------- bulk layer + minimap (canvas 2D, legacy drawBulk / drawMinimap) ---------- */
  useEffect(() => {
    const cv = bulkRef.current; if (!cv || !model) return;
    const dpr = window.devicePixelRatio || 1; const W = Math.max(1, size.w), H = Math.max(1, size.h);
    if (cv.width !== Math.floor(W * dpr) || cv.height !== Math.floor(H * dpr)) { cv.width = Math.floor(W * dpr); cv.height = Math.floor(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const css = getComputedStyle(stageRef.current);
    const col = { edge: css.getPropertyValue('--edge').trim() || '#AEAEB2', accent: css.getPropertyValue('--accent').trim() || '#0071E3', surface: css.getPropertyValue('--surface').trim() || '#fff', sep: css.getPropertyValue('--sep-strong').trim() || '#ddd' };
    c.save(); c.translate(vp.x, vp.y); c.scale(k, k);
    c.lineWidth = lod === 'overview' ? 1.2 / k : 1.5 / k; c.strokeStyle = col.edge; c.lineCap = 'round';
    let drawn = 0;
    for (const rec of model.edges) {
      if (svgEdgeIds.has(rec.de.id) || !edgeOnScreen(rec.a, rec.b)) continue;
      c.beginPath();
      if (lod !== 'overview') { try { c.stroke(new Path2D(rec.geo.d)); } catch { c.moveTo(rec.a.x, rec.a.y); c.lineTo(rec.b.x, rec.b.y); c.stroke(); } }
      else { c.moveTo(rec.a.x, rec.a.y); c.lineTo(rec.b.x, rec.b.y); c.stroke(); }
      if (++drawn >= (lod === 'overview' ? 2500 : 4000)) break;
    }
    if (lod === 'overview' || lod === 'capsule') {
      for (const [id, r] of model.pos) {
        if (mountedSet.has(id)) continue;
        if (r.x + r.w / 2 < worldView.x1 || r.x - r.w / 2 > worldView.x2 || r.y + r.h / 2 < worldView.y1 || r.y - r.h / 2 > worldView.y2) continue;
        const sel = S.selection.nodes.has(id);
        c.fillStyle = sel ? col.accent : col.surface; c.strokeStyle = sel ? col.accent : col.sep; c.lineWidth = 1 / k;
        c.beginPath();
        if (lod === 'overview') { const s = Math.max(8 / k, Math.min(r.w, r.h)); if (c.roundRect) c.roundRect(r.x - s / 2, r.y - s / 2, s, s, Math.min(s / 3, 8 / k)); else c.rect(r.x - s / 2, r.y - s / 2, s, s); c.fill(); }
        else { if (c.roundRect) c.roundRect(r.x - r.w / 2, r.y - r.h / 2, r.w, r.h, Math.min(r.w, r.h, Math.max(6 / k, 10))); else c.rect(r.x - r.w / 2, r.y - r.h / 2, r.w, r.h); c.fill(); c.stroke(); }
      }
    }
    c.restore();
  });
  const mini = useRef(null);
  useEffect(() => {
    const cv = miniRef.current; if (!cv || !model) return;
    const dpr = window.devicePixelRatio || 1; const W = cv.clientWidth || 168, H = cv.clientHeight || 108;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const rs = [...model.pos.entries()]; if (!rs.length) { mini.current = null; return; }
    const v = { x: -vp.x / k, y: -vp.y / k, w: size.w / k, h: size.h / k };
    const x1 = Math.min(v.x, ...rs.map(([, r]) => r.x - r.w / 2)) - 40, y1 = Math.min(v.y, ...rs.map(([, r]) => r.y - r.h / 2)) - 40;
    const x2 = Math.max(v.x + v.w, ...rs.map(([, r]) => r.x + r.w / 2)) + 40, y2 = Math.max(v.y + v.h, ...rs.map(([, r]) => r.y + r.h / 2)) + 40;
    const s = Math.min(W / (x2 - x1), H / (y2 - y1)); const ox = (W - (x2 - x1) * s) / 2, oy = (H - (y2 - y1) * s) / 2;
    mini.current = { x1, y1, s, ox, oy };
    const css = getComputedStyle(stageRef.current); const l4 = css.getPropertyValue('--label-4').trim() || '#aaa', ac = css.getPropertyValue('--accent').trim() || '#0066cc';
    for (const [id, r] of rs) { const sel = S.selection.nodes.has(id); c.globalAlpha = sel ? 1 : 0.7; c.fillStyle = sel ? ac : l4; c.fillRect(ox + (r.x - r.w / 2 - x1) * s, oy + (r.y - r.h / 2 - y1) * s, Math.max(2, r.w * s), Math.max(2, r.h * s)); }
    c.globalAlpha = 1; c.strokeStyle = ac; c.lineWidth = 1.5; c.strokeRect(ox + (v.x - x1) * s, oy + (v.y - y1) * s, v.w * s, v.h * s);
  });
  const miniNav = (e) => {
    const mm = mini.current; if (!mm) return;
    const r = e.currentTarget.getBoundingClientRect();
    const wx = (e.clientX - r.left - mm.ox) / mm.s + mm.x1, wy = (e.clientY - r.top - mm.oy) / mm.s + mm.y1;
    store.setViewport({ ...L.current.vp, x: size.w / 2 - wx * k, y: size.h / 2 - wy * k });
  };

  if (!model) return <main className="stage" id="stage" ref={stageRef} tabIndex={0} />;

  /* ---------- chrome state ---------- */
  const { idx, vm } = model;
  const statusMap = display.status;
  const fs = Number(Settings.get('canvasFontSize')) || 13;
  const alignSetting = Settings.get('canvasFontAlign') || 'auto';
  const gsActive = !!gv && ['drag', 'resize', 'connect', 'reconnect', 'marquee', 'pan'].includes(gv.kind);
  const tip = hover ? (hover.kind === 'edge' ? { kind: 'edge', id: hover.id, ends: (() => { const e = idx.edges.get(hover.id); return e ? [e.source, e.target] : []; })() } : { kind: 'node', id: hover.id, ends: [hover.id] }) : null;
  const stageCls = ['stage', readonly && 'readonly', `align-${alignSetting}`, lod === 'simple' && 'z-simple', lod === 'capsule' && 'z-capsule', lod === 'overview' && 'z-overview',
    ui.editMode && 'edit-mode', spaceDown && 'space', gv?.kind === 'pan' && 'panning', gv?.kind === 'drag' && 'dragging-active', gv?.kind === 'drag' && gv.magnetic && 'magnetic-active',
    gv?.kind === 'resize' && 'resizing-active', tip?.kind === 'edge' && 'has-edge-tip', v3d.stageOn && 'v3d', v3d.live && 'v3d-live'].filter(Boolean).join(' ');
  const gridGs = 22 * k;
  const selNodeIds = [...S.selection.nodes].filter((id) => model.pos.has(id));
  let ctxBar = null;
  if (!readonly && selNodeIds.length && !gsActive && !renaming) {
    const rs = selNodeIds.map((id) => model.pos.get(id));
    const top = Math.min(...rs.map((r) => r.y - r.h / 2));
    const cx = (Math.min(...rs.map((r) => r.x - r.w / 2)) + Math.max(...rs.map((r) => r.x + r.w / 2))) / 2;
    const sp = { x: cx * k + vp.x, y: top * k + vp.y };
    ctxBar = { left: clamp(sp.x, 160, size.w - 160), top: Math.max(56, sp.y), ids: selNodeIds };
  }
  const singleEdge = !readonly && S.selection.edges.size === 1 && !S.selection.nodes.size ? [...S.selection.edges][0] : null;
  const knobRec = singleEdge ? model.edges.find((x) => x.de.edgeId === singleEdge && !x.de.aggregated) : null;
  const knobGeo = knobRec ? model.edgeGeom(knobRec.a, knobRec.b, 0, knobRec.e, knobRec.de) : null;
  const noNodes = S.mode === 'live' && !vm.visible.size;
  const path = S.ctx ? modulePath(model.g, S.ctx) : [];

  return (
    <main className={stageCls} id="stage" ref={stageRef} tabIndex={0} aria-label="System canvas. Double-click to add a block." style={{ '--inv': Math.min(2.0, 1 / k).toFixed(3) }}>
      <div className="grid-bg" id="grid" style={{ backgroundSize: `${gridGs}px ${gridGs}px`, backgroundPosition: `${vp.x % gridGs}px ${vp.y % gridGs}px`, opacity: k < 0.4 ? 0 : k < 0.6 ? (k - 0.4) * 5 : 1 }} />
      <canvas className="bulk-layer" id="bulk" ref={bulkRef} aria-hidden="true" />
      <div className={`world${ctxAnim ? ' ' + ctxAnim : ''}`} id="world" ref={worldRef} style={{ transform: `translate3d(${vp.x}px, ${vp.y}px, 0) scale(${k})` }}>
        <div id="frames">
          {model.frames.map((f) => {
            const st = { transform: `translate3d(${f.rect.x}px, ${f.rect.y}px, 0)`, width: f.rect.w, height: f.rect.h };
            if (f.color) { st['--frame-fill'] = `color-mix(in srgb, ${f.color} 14%, transparent)`; st['--frame-ring'] = `color-mix(in srgb, ${f.color} 45%, transparent)`; }
            return (
              <div key={f.key} className={`frame ${f.kind}${S.selection.group === f.id ? ' sel' : ''}${f.shadow ? ' shadow' : ''}`} data-frame={f.key} style={st}>
                <div className="frame-head" data-frame-head={f.key}>
                  {f.kind === 'module' ? <>
                    <Icon name="cube" className="sm" /><span>{f.name}</span>
                    <button data-act="collapse" aria-label="Collapse module" title="Collapse"><Icon name="collapse" className="sm" /></button>
                    <button data-act="focus" aria-label="Focus module" title="Focus"><Icon name="fit" className="sm" /></button>
                    <button data-act="enter" aria-label="Open module" title="Open"><Icon name="chevR" className="sm" /></button>
                  </> : <>
                    <Icon name="group" className="sm" /><span>{f.name}</span>
                    <button data-act="to-module" aria-label="Convert to module" title="Convert to module"><Icon name="cube" className="sm" /></button>
                  </>}
                </div>
              </div>
            );
          })}
        </div>
        <svg className="edges-svg" id="edges" ref={svgRef} aria-hidden="true">
          <defs>
            {Object.entries(MARKER_STATES).map(([mk, c]) => (
              <React.Fragment key={mk}>
                <marker id={`m-arrow-${mk}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M1 1.5 9 5 1 8.5Z" style={{ fill: c }} /></marker>
                <marker id={`m-circle-${mk}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse"><circle cx="5" cy="5" r="3.2" style={{ fill: 'var(--canvas)', stroke: c, strokeWidth: 1.6 }} /></marker>
                <marker id={`m-cross-${mk}`} viewBox="0 0 10 10" refX="6" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse"><path d="M2 2 8 8M8 2 2 8" style={{ stroke: c, strokeWidth: 1.6, fill: 'none' }} /></marker>
              </React.Fragment>
            ))}
          </defs>
          <g>
            {svgEdges.map(({ de, e, geo }) => {
              const selected = S.selection.edges.has(de.edgeId);
              const st = statusMap.get(de.edgeId) || '';
              const mk = selected ? 'sel' : st || 'def';
              const head = e.head === 'none' || e.stroke === 'invisible' ? undefined : `url(#m-${e.head}-${mk})`;
              const isTip = tip?.kind === 'edge' && tip.id === de.edgeId;
              const cls = `e ${e.stroke}${de.aggregated ? ' agg' : ''}${st ? ' ' + st : ''}${selected ? ' sel' : ''}${isTip ? ' tip' : ''}${tip?.kind === 'edge' && !isTip ? ' dim' : ''}`;
              return (
                <g key={de.id} className={cls} data-edge={de.edgeId} style={e.colorOverride ? { '--e-color': e.colorOverride } : undefined}>
                  <path className="e-hit" data-edge={de.edgeId} d={geo.d} />
                  <path className="e-path" d={geo.d} markerEnd={head} markerStart={e.bidir && e.head === 'arrow' ? `url(#m-arrow-${mk})` : undefined} />
                </g>
              );
            })}
          </g>
          <g>
            {model.ports.map((p) => <path key={p.key} className="port-edge" d={p.d} />)}
            {gv?.tempD ? <path className="temp" d={gv.tempD} markerEnd="url(#m-arrow-sel)" /> : null}
            {ghost ? (() => { const src = model.pos.get(ghost.fromId); return src ? <path className="temp" d={model.edgeGeom(src, { x: ghost.x, y: ghost.y, w: 190, h: 40 }, 0).d} markerEnd="url(#m-arrow-sel)" /> : null; })() : null}
            {knobGeo ? [['source', knobGeo.sx, knobGeo.sy], ['target', knobGeo.tx, knobGeo.ty]].map(([end, x, y]) => <circle key={end} className="knob" r="5" cx={x} cy={y} data-knob={end} data-edge={singleEdge} />) : null}
          </g>
        </svg>
        <div id="nodes">
          {mounted.map((id) => {
            const n = idx.nodes.get(id), p = model.pos.get(id); if (!n || !p) return null;
            const mod = idx.moduleByNode.get(id);
            const scale = typeof n.scale === 'number' && n.scale > 0 ? clamp(n.scale, 0.4, 3.0) : 1;
            const nfs = fs * scale, fontScale = nfs / 13, pill = ['stadium', 'circle', 'dcircle'].includes(n.shape);
            const bf = Settings.get('canvasBoxFit') || 'normal';
            const padX = Math.round(((pill ? 18 : 14) * 0.3 + (pill ? 18 : 14) * fontScale * 0.7) * (bf === 'spacious' ? 1.3 : bf === 'compact' ? 0.75 : 1) * scale);
            const extra = (mod ? Math.round(28 * fontScale) : 0) + Math.round(Math.max(14 * scale, nfs * 1.15)) + Math.round(7 * scale);
            const innerW = Math.max(30 * scale, p.w - padX * 2 - extra);
            const multiline = String(n.label || '').includes('\n') || measure(String(n.label || ''), titleFont(nfs, fontFamily)) > innerW;
            const ann = model.annCount.get(id);
            const flags = [gv?.dragging?.has(id) && 'dragging', gv?.resizingId === id && 'resizing', gv?.repelling?.has(id) && 'repelling',
              (gv?.kind === 'connect' || gv?.kind === 'reconnect') && id !== gv.exclude && 'candidate', gv?.target === id && 'target',
              tip?.ends.includes(id) && 'tip-end', pulseId === id && 'pulse', enterMap?.has(id) && 'enter'].filter(Boolean).join(' ');
            return (
              <NodeBlock key={id} id={id} label={n.label} shape={n.shape} type={n.type} status={n.status} tags={n.tags}
                align={n.align || alignSetting} valign={n.valign} fillColor={n.fillColor} scale={scale} custom={!!(n.w || n.h)}
                x={p.x} y={p.y} w={p.w} h={p.h} isModule={!!mod} kids={model.kidCount.get(id) || 0}
                annKey={ann ? `${ann.note}|${ann.decision}|${ann.assumption}|${ann.risk}` : ''} ext={(model.externalByNode.get(id) || []).length}
                diff={statusMap.get(id) || ''} multiline={multiline} sel={S.selection.nodes.has(id)} flags={flags} enterDelay={enterMap?.get(id)} />
            );
          })}
        </div>
        <div id="labels">
          {svgEdges.map(({ de, e, geo }) => {
            const text = de.aggregated ? '' : e.label; if (!text) return null;
            const st = statusMap.get(de.edgeId) || '';
            return <div key={de.id} className={`e-label${S.selection.edges.has(de.edgeId) ? ' sel' : ''}${st ? ' ' + st : ''}`} data-edge={de.edgeId} style={{ left: geo.mx, top: geo.my }}>{text}</div>;
          })}
          {model.ports.map((p) => (
            <button key={p.key} className="port" data-port={p.external} title={`${p.side < 0 ? 'Input from' : 'Output to'} ${p.label} (outside this module)`} style={{ left: p.x, top: p.y }}>
              <Icon name={p.side < 0 ? 'enter' : 'share'} /><span>{p.label}</span>
            </button>
          ))}
          {gv?.ghost ? <div id="ghost-blk" className="ghost-blk" style={{ left: gv.ghost.x, top: gv.ghost.y }}>New block</div> : null}
          {ghost ? <GhostInput ghost={ghost} onDone={(label, chain) => {
            setGhost(null);
            if (!label) { stageRef.current?.focus({ preventScroll: true }); return; }
            const from = idx.nodes.get(ghost.fromId); const o = model.off(from ? from.parent : S.ctx);
            const res = actions.createConnectedNode(ghost.fromId, { x: ghost.x - o.x, y: ghost.y - o.y, label });
            if (!res) return;
            pendingDraw.current.add(res.edgeId);
            if (chain) requestAnimationFrame(() => requestAnimationFrame(() => quickAdd(res.nodeId)));
            else stageRef.current?.focus({ preventScroll: true });
          }} /> : null}
          {renaming && model.pos.get(renaming) ? (() => {
            const r = model.pos.get(renaming); const n = idx.nodes.get(renaming);
            const inH = Math.max(30, Math.round(fs * 1.85)); const effAlign = n.align || alignSetting;
            return <RenameInput key={renaming} node={n} rect={r} height={inH} align={effAlign === 'center' || effAlign === 'auto' ? 'center' : effAlign === 'right' ? 'right' : 'left'}
              onDone={(v) => { setRenaming(null); if (v != null) actions.renameNode(renaming, v); stageRef.current?.focus({ preventScroll: true }); }} />;
          })() : null}
        </div>
      </div>
      <div className="overlay" id="overlay">
        {ctxBar ? <CtxBar bar={ctxBar} idx={idx} goTo={goTo} quickAdd={quickAdd} declutter={declutter} startRename={startRename} /> : null}
        {hover ? <HoverCard hover={hover} idx={idx} /> : null}
        {gv?.marquee ? <div id="marquee" className="marquee" style={gv.marquee} /> : null}
        {gv?.badge ? <div id="resize-badge" className="resize-badge" style={{ left: gv.badge.left, top: gv.badge.top, transform: 'translate(-50%, 0)' }}>{gv.badge.text}</div> : null}
      </div>
      <nav className={`crumbs${path.length ? '' : ' hidden'}`} id="crumbs" aria-label="Module path">
        {path.length ? <>
          <button onClick={() => goTo(null)}>Main system</button>
          {path.map((m, i) => <React.Fragment key={m.id}><Icon name="chevR" className="sm chev" /><button aria-current={i === path.length - 1 ? 'page' : undefined} onClick={() => goTo(m.id)}>{m.name}</button></React.Fragment>)}
        </> : null}
      </nav>
      <div id="banner"><Banner layoutBusy={layoutBusy} cancelLayout={cancelLayout} /></div>
      <div className="zoom-ctl" role="group" aria-label="Zoom and canvas font size">
        <button className="icon-btn" aria-label="Zoom out" title="Zoom out" onClick={() => zoomAt(1 / 1.2, size.w / 2, size.h / 2)}><Icon name="minus" className="sm" /></button>
        <button className="pct" title="Reset to 100%" onClick={() => setVp({ ...vp, zoom: 1 }, true)}>{Math.round(k * 100)}%</button>
        <button className="icon-btn" aria-label="Zoom in" title="Zoom in" onClick={() => zoomAt(1.2, size.w / 2, size.h / 2)}><Icon name="plus" className="sm" /></button>
        <button className="icon-btn" aria-label="Fit to screen" title="Fit to screen (⇧1)" onClick={() => fit(true)}><Icon name="fit" className="sm" /></button>
        <span className="tb-sep" style={{ height: 16, margin: '0 2px' }} />
        <button className="icon-btn" aria-label="Smaller canvas font" title="Smaller font (Shift+[)" onClick={() => ui.stepFontSize(-1)}><Icon name="fontDec" className="sm" /></button>
        <button className="pct" title="Canvas font size & typography (Click to customize)" aria-haspopup="dialog" onClick={(e) => ui.openTypography(e.currentTarget)}>{fs}px</button>
        <button className="icon-btn" aria-label="Larger canvas font" title="Larger font (Shift+])" onClick={() => ui.stepFontSize(1)}><Icon name="fontInc" className="sm" /></button>
      </div>
      <div className="minimap" id="minimap" aria-label="Minimap" title="Click to navigate"
        onPointerDown={(e) => { e.stopPropagation(); miniNav(e); e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (e.buttons) miniNav(e); }}>
        <canvas ref={miniRef} />
      </div>
      <div className={`empty${noNodes ? '' : ' hidden'}`} id="empty">
        {!S.ctx ? (
          <div className="empty-card" id="empty-root">
            <h2>What are you building?</h2>
            <p>Paste a Mermaid flowchart, describe a system for AI to draft, or start placing blocks yourself.</p>
            <div className="empty-actions">
              <button className="btn lg primary" onClick={() => ui.openSheet('importMermaid')}>Paste Mermaid</button>
              <button className="btn lg" onClick={() => ui.openSheet('generate')}>Describe with AI</button>
              <button className="btn lg" onClick={addBlockCenter}>Start blank</button>
            </div>
            <div className="example">Try describing: “Authentication service with login, JWT tokens, Redis sessions and PostgreSQL.” Or <button onClick={() => { const r = parseMermaid(EXAMPLE); if (r.graph) actions.importMermaid(EXAMPLE); }}>load the example flowchart</button>.</div>
          </div>
        ) : (
          <div className="empty-card" id="empty-module">
            <h2>This module is empty</h2>
            <p>Double-click anywhere to add a block inside it.</p>
            <div className="empty-actions"><button className="btn lg primary" onClick={addBlockCenter}>Add block</button></div>
          </div>
        )}
      </div>
      {children}
      {v3d.btn === 'loading' ? <div className="v3d-loading" role="status">Loading 3D…</div> : null}
      <FeatureBoundary name="The 3D view" compact><View3DLayer engine={v3d} frame={{ model, display, selection: S.selection, vp, size, ctx: S.ctx, mode: S.mode }} /></FeatureBoundary>
    </main>
  );

});

/** Legacy App.fillCtxBar — the floating selection toolbar. A stable component (not defined inside
 * the stage's render) so its pop-in animation plays once per appearance, not on every frame. */
function CtxBtn({ ic, label, title, onClick }) {
  return <button className="icon-btn" title={title || label} aria-label={title || label} onClick={(e) => { e.stopPropagation(); onClick(e); }}><Icon name={ic} className="sm" />{label ? <span>{label}</span> : null}</button>;
}
function CtxBar({ bar, idx, goTo, quickAdd, declutter, startRename }) {
  const { actions, ui } = useEditor();
  const B = CtxBtn;
  const sep = <span className="sep" />;
  const ids = bar.ids;
  let content;
  if (ids.length === 1) {
    const id = ids[0]; const mod = idx.moduleByNode.get(id);
    content = <>
      <B ic="plus" title="Add connected block (Tab)" onClick={() => quickAdd(id)} />
      <B ic="note" title="Add note" onClick={() => ui.startAnnotation('note')} />
      <B ic="duplicate" title={`Duplicate (${MOD}D)`} onClick={() => actions.duplicateSelection()} />
      {mod ? <><B ic="enter" label="Open" onClick={() => goTo(mod.id)} /><B ic="expand" title="Expand in place" onClick={() => actions.setModuleCollapsed(mod.id, false)} /></>
        : <B ic="cube" title="Create module" onClick={() => actions.createModule()} />}
      <B ic="wand" title="Toggle Edit Size (E)" onClick={() => ui.toggleEditMode()} />
      <B ic="scale" title="Scale block ([ / ])" onClick={(e) => ui.openMenu(e.currentTarget, ui.scaleMenuItems())} />
      <B ic="align" title="Text alignment" onClick={(e) => ui.openMenu(e.currentTarget, ui.alignMenuItems(ids))} />
      {sep}<B ic="sparkle" label="Ask AI" onClick={() => ui.focusAI()} />
      <B ic="more" title="More" onClick={(e) => ui.openMenu(e.currentTarget, ui.moreMenuItems(id, { quickAdd, declutter, startRename }))} />
    </>;
  } else {
    content = <>
      <B ic="cube" label="Module" onClick={() => actions.createModule()} />
      <B ic="group" label="Group" onClick={() => ui.createGroup()} />
      <B ic="duplicate" title="Duplicate" onClick={() => actions.duplicateSelection()} />
      <B ic="scale" title="Scale blocks ([ / ])" onClick={(e) => ui.openMenu(e.currentTarget, ui.scaleMenuItems())} />
      <B ic="magnet" label="Repel" title="Magnetic Repulsion / Declutter (Shift+M)" onClick={() => declutter(ids)} />
      <B ic="align" title="Text alignment" onClick={(e) => ui.openMenu(e.currentTarget, ui.alignMenuItems(ids))} />
      {sep}<B ic="sparkle" label="Ask AI" onClick={() => ui.focusAI()} />
      <B ic="trash" title="Delete" onClick={() => actions.deleteSelection()} />
    </>;
  }
  return <div className="ctx-bar" id="ctxbar" role="toolbar" aria-label="Selection actions" style={{ left: bar.left, top: bar.top }}>{content}</div>;
}

function HoverCard({ hover, idx }) {
  const stLbl = { planned: 'Planned', 'in progress': 'In progress', done: 'Done', blocked: 'Blocked' };
  const chips = (...xs) => xs.filter(Boolean).map((t, i) => <span key={i} className="hc-chip">{t}</span>);
  let body = null;
  if (hover.kind === 'node') {
    const n = idx.nodes.get(hover.id); if (!n) return null;
    const links = (idx.incoming.get(hover.id) || []).length + (idx.outgoing.get(hover.id) || []).length;
    const notes = idx.notesByTarget.get(hover.id) || [];
    const note = notes[0] ? String(notes[0].title || notes[0].body || '').trim() : '';
    body = <>
      <div className="hc-kicker">{idx.moduleByNode.has(hover.id) ? 'Module' : 'Block'}</div>
      <div className="hc-title">{n.label || 'Untitled'}</div>
      <div className="hc-meta">{chips(n.type, stLbl[n.status] || n.status, n.owner, `${links} links`)}</div>
      {note ? <div className="hc-note">{note.length > 110 ? note.slice(0, 108) + '…' : note}</div> : null}
    </>;
  } else {
    const e = idx.edges.get(hover.id); if (!e) return null;
    const a = idx.nodes.get(e.source), b = idx.nodes.get(e.target);
    const aName = a?.label || e.source, bName = b?.label || e.target;
    body = <>
      <div className="hc-kicker">{e.relationshipType || 'Connection'}</div>
      <div className="hc-title">{e.label || `${aName} → ${bName}`}</div>
      <div className="hc-ends"><div className="hc-end"><span>From</span><b>{aName}</b></div><div className="hc-end"><span>To</span><b>{bName}</b></div></div>
      {e.description ? <div className="hc-note">{e.description.length > 110 ? e.description.slice(0, 108) + '…' : e.description}</div> : null}
    </>;
  }
  return <div className={`hover-card${hover.show ? ' show' : ''}`} id="hover-card" role="tooltip" style={{ left: hover.left, top: hover.top }}>{body}</div>;
}

function GhostInput({ ghost, onDone }) {
  const ref = useRef(null); const done = useRef(false);
  useEffect(() => { requestAnimationFrame(() => ref.current?.focus()); }, []);
  const finish = (chain) => { if (done.current) return; done.current = true; onDone(ref.current.value.trim().slice(0, 120), chain); };
  return (
    <div className="ghost-input" style={{ left: ghost.x, top: ghost.y }}>
      <input ref={ref} type="text" placeholder="Name the block" aria-label="New block name"
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(false); } else if (e.key === 'Tab') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { done.current = true; onDone('', false); } }}
        onBlur={() => setTimeout(() => finish(false), 0)} />
      <div className="hint">Return to add, Tab to add another</div>
    </div>
  );
}

function RenameInput({ node, rect, height, align, onDone }) {
  const ref = useRef(null); const done = useRef(false);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const finish = (save) => { if (done.current) return; done.current = true; const v = ref.current.value.trim(); onDone(save && v && v !== node.label ? v : null); };
  return <input ref={ref} className="rename-input" type="text" defaultValue={node.label} aria-label="Block name"
    style={{ left: rect.x - rect.w / 2, top: rect.y - height / 2, width: rect.w, height, textAlign: align }}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } if (e.key === 'Escape') { e.preventDefault(); finish(false); } }}
    onBlur={() => finish(true)} />;
}

function Banner({ layoutBusy, cancelLayout }) {
  const { store, actions, ui } = useEditor();
  const S = useEditorStore(store, useCallback((s) => ({ mode: s.editorMode, preview: s.preview, compare: s.compare }), []));
  const legend = <div className="legend"><span><i style={{ background: 'var(--green)' }} />Added</span><span><i style={{ background: 'var(--orange)' }} />Changed</span><span><i style={{ background: 'var(--red)' }} />Removed</span></div>;
  return <>
    {S.mode === 'preview' && S.preview ? (
      <div className="mode-banner" role="status">
        <div className="mb-text">Previewing {S.preview.version.name} <span>{S.preview.version.auto ? '(automatic snapshot)' : new Date(S.preview.version.timestamp).toLocaleString()}</span></div>
        <button className="btn" onClick={() => actions.startCompare(S.preview.version.id, 'current')}>Compare with current</button>
        <button className="btn primary" onClick={() => actions.restorePreviewed()}>Restore</button>
        <button className="btn" onClick={() => actions.exitMode()}>Cancel</button>
      </div>
    ) : null}
    {S.mode === 'compare' && S.compare ? <div className="mode-banner" role="status"><div className="mb-text">{S.compare.aName} <span>to</span> {S.compare.bName}</div>{legend}<button className="btn primary" onClick={() => actions.exitMode()}>Done</button></div> : null}
    {S.mode === 'proposal' ? <div className="mode-banner" role="status"><div className="mb-text">Reviewing AI proposal</div>{legend}</div> : null}
    {ui.editMode ? <div id="edit-mode-pill" className="edit-mode-pill"><Icon name="wand" className="sm" /><span>Edit &amp; Resize Mode (E)</span><button type="button" onClick={() => ui.toggleEditMode(false)}>Done</button></div> : null}
    {layoutBusy ? <div id="layout-banner" className="mode-banner"><span id="layout-banner-text">{layoutBusy}</span><button className="btn" type="button" onClick={cancelLayout}>Cancel</button></div> : null}
  </>;
}

export default Stage;

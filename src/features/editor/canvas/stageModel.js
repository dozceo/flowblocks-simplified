/* Stage model — everything the legacy Canvas.render() derived before touching the DOM: world-space
 * block rects, frames (expanded modules + groups), edge geometry with parallel-edge lanes, module
 * boundary ports, annotation / child / external-link counts, and level of detail. Pure (no React,
 * no DOM) so the canvas component only has to draw it. */
import { GridIndex, index as buildIndex, isDescendantOf, modulePath, visibleModel } from '../../../core/graph/index.js';
import { worldOffsetOf } from './viewport.js';
import { makeEdgeGeom } from './edges.js';

/** Legacy Canvas.lodLevel. */
export function lodLevel(k, n) {
  if (n <= 220) return k < 0.20 ? 'simple' : 'detail';
  if (n <= 800) return k < 0.14 ? 'capsule' : k < 0.26 ? 'simple' : 'detail';
  if (k < 0.10) return 'overview';
  if (k < 0.16) return 'capsule';
  if (k < 0.28) return 'simple';
  return 'detail';
}

export function buildStageModel({ g, ctx, sizer, routes, boardStyle }) {
  const idx = buildIndex(g);
  const vm = visibleModel(g, ctx);
  const annCount = new Map();
  for (const nt of g.notes) {
    if (!nt.targetId) continue;
    const c = annCount.get(nt.targetId) || { note: 0, decision: 0, assumption: 0, risk: 0 };
    c[nt.kind] = (c[nt.kind] || 0) + 1; annCount.set(nt.targetId, c);
  }
  const kidCount = new Map();
  for (const m of g.modules) kidCount.set(m.nodeId, (idx.children.get(m.id) || []).length);
  const externalByNode = new Map();
  for (const e of g.edges) {
    const rs = vm.rep.get(e.source), rt = vm.rep.get(e.target);
    if (rs && !rt) { if (!externalByNode.has(rs)) externalByNode.set(rs, []); externalByNode.get(rs).push({ edgeId: e.id, otherId: e.target }); }
    else if (rt && !rs) { if (!externalByNode.has(rt)) externalByNode.set(rt, []); externalByNode.get(rt).push({ edgeId: e.id, otherId: e.source }); }
  }
  const off = (parentId) => worldOffsetOf(idx, parentId || null, ctx);
  const pos = new Map();
  for (const id of vm.visible) {
    const n = idx.nodes.get(id); if (!n) continue;
    const isMod = idx.moduleByNode.has(id);
    const s = sizer(n, isMod, kidCount.get(id) || 0);
    const o = off(n.parent);
    pos.set(id, { x: (n.x || 0) + o.x, y: (n.y || 0) + o.y, w: s.w, h: s.h, hasMeta: s.hasMeta });
  }
  const spatial = new GridIndex(256);
  for (const [id, p] of pos) spatial.insert(id, p.x, p.y, p.w, p.h);

  // frames (legacy frameRects): expanded modules deepest-first so parents enclose children, then groups
  const bbox = (ids, pad, top) => {
    const rs = ids.map((id) => pos.get(id)).filter(Boolean);
    if (!rs.length) return null;
    const x1 = Math.min(...rs.map((r) => r.x - r.w / 2)) - pad, y1 = Math.min(...rs.map((r) => r.y - r.h / 2)) - pad - top;
    const x2 = Math.max(...rs.map((r) => r.x + r.w / 2)) + pad, y2 = Math.max(...rs.map((r) => r.y + r.h / 2)) + pad;
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  };
  const frames = [];
  const gIdx = buildIndex(g); // one index for every frame-nesting check below
  const depth = (f) => modulePath(g, f.moduleId).length;
  const frameRect = new Map();
  for (const f of vm.frames.slice().sort((a, b) => depth(b) - depth(a))) {
    const inner = vm.frames.filter((o) => o !== f && isDescendantOf(g, o.nodeId, f.moduleId, gIdx)).map((o) => frameRect.get(o.moduleId)).filter(Boolean);
    const r = bbox(f.members, 26, 22);
    if (!r) continue;
    for (const ir of inner) { const x2 = Math.max(r.x + r.w, ir.x + ir.w + 16), y2 = Math.max(r.y + r.h, ir.y + ir.h + 16); r.x = Math.min(r.x, ir.x - 16); r.y = Math.min(r.y, ir.y - 38); r.w = x2 - r.x; r.h = y2 - r.y; }
    frameRect.set(f.moduleId, r);
    frames.push({ key: 'm:' + f.moduleId, kind: 'module', id: f.moduleId, nodeId: f.nodeId, name: idx.nodes.get(f.nodeId).label, rect: r, members: f.members });
  }
  for (const gr of vm.groups) {
    const ids = gr.nodeIds.filter((id) => pos.has(id));
    const kids = g.groups.filter((x) => x.parentGroupId === gr.id).flatMap((x) => x.nodeIds).filter((id) => pos.has(id));
    const r = bbox([...ids, ...kids], 22, 22);
    if (r) frames.push({ key: 'g:' + gr.id, kind: 'group', id: gr.id, name: gr.name, rect: r, color: gr.color, shadow: !!gr.shadow, members: [...ids, ...kids] });
  }

  const edgeGeom = makeEdgeGeom({ pos, spatial, vmEdges: vm.edges, direction: g.board.direction || 'LR', boardStyle: g.board.arrowStyle || boardStyle || 'curved', routes });
  const pairCount = new Map(), pairIdx = new Map();
  for (const e of vm.edges) { const k = [e.source, e.target].sort().join('|'); pairCount.set(k, (pairCount.get(k) || 0) + 1); }
  const edges = [];
  for (const de of vm.edges) {
    const a = pos.get(de.source), b = pos.get(de.target); if (!a || !b) continue;
    const e = idx.edges.get(de.edgeId); if (!e) continue;
    const k = [de.source, de.target].sort().join('|'); const i = pairIdx.get(k) || 0; pairIdx.set(k, i + 1);
    const lane = pairCount.get(k) > 1 ? (i - (pairCount.get(k) - 1) / 2) * (de.source < de.target ? 1 : -1) : 0;
    de.lane = lane;
    edges.push({ de, e, a, b, geo: edgeGeom(a, b, lane, e, de) });
  }

  // module boundary ports (legacy renderPorts)
  const ports = [];
  if (ctx && pos.size) {
    const horiz = g.board.direction === 'LR' || g.board.direction === 'RL';
    const all = [...pos.values()];
    const bx1 = Math.min(...all.map((r) => r.x - r.w / 2)), bx2 = Math.max(...all.map((r) => r.x + r.w / 2));
    const by1 = Math.min(...all.map((r) => r.y - r.h / 2)), by2 = Math.max(...all.map((r) => r.y + r.h / 2));
    const usedIn = [], usedOut = [];
    const place = (list, side) => {
      const byInternal = new Map();
      for (const p of list) { if (!p.internal || !pos.has(p.internal)) continue; const arr = byInternal.get(p.internal) || []; if (!arr.some((x) => x.external === p.external)) arr.push(p); byInternal.set(p.internal, arr); }
      for (const [internal, arr] of byInternal) {
        const r = pos.get(internal);
        arr.forEach((p, i) => {
          const ext = idx.nodes.get(p.external); if (!ext) return;
          const spread = (i - (arr.length - 1) / 2) * 34;
          let x = horiz ? (side < 0 ? bx1 - 120 : bx2 + 120) : r.x + spread * 3;
          let y = horiz ? r.y + spread : (side < 0 ? by1 - 70 : by2 + 70);
          const used = side < 0 ? usedIn : usedOut; let guard = 0;
          while (used.some((u) => (horiz ? Math.abs(u - y) < 32 : Math.abs(u - x) < 150)) && guard++ < 50) { if (horiz) y += 34; else x += 150; }
          used.push(horiz ? y : x);
          const a = { x, y, w: 10, h: 10 };
          ports.push({ key: `${side}:${internal}:${p.external}`, side, x, y, external: p.external, label: ext.label, d: (side < 0 ? edgeGeom(a, r, 0) : edgeGeom(r, a, 0)).d });
        });
      }
    };
    place(vm.ports.inputs, -1); place(vm.ports.outputs, 1);
  }
  return { g, idx, vm, pos, spatial, frames, edges, ports, annCount, kidCount, externalByNode, edgeGeom, off };
}

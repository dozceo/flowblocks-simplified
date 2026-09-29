/* Magnetic repulsion — the legacy Canvas.runMagneticRepulsion (declutter) and live drag repulsion,
 * ported from DOM element transforms onto a position map. Arithmetic, padding constants, damping and
 * iteration counts are unchanged from the legacy editor so blocks settle in the same places.
 *
 * `pos` is Map<id, {x, y, w, h}> in the current context's world space; node objects are GraphIR
 * nodes (x/y relative to their own parent module); `off(parentId)` returns a parent's world offset. */

function relax(boxes, padX, padY, maxIters, damp) {
  const N = boxes.length;
  for (let iter = 0; iter < maxIters; iter++) {
    let moved = false;
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        const bi = boxes[i], bj = boxes[j];
        const dx = bj.x - bi.x, dy = bj.y - bi.y;
        const reqX = (bi.w + bj.w) / 2 + padX, reqY = (bi.h + bj.h) / 2 + padY;
        const absDx = Math.abs(dx), absDy = Math.abs(dy);
        if (absDx < reqX && absDy < reqY) {
          moved = true;
          const overlapX = reqX - absDx, overlapY = reqY - absDy;
          const normX = overlapX / reqX, normY = overlapY / reqY;
          let pushX = 0, pushY = 0;
          if (normY <= normX) pushY = (absDy > 0.1 ? (dy >= 0 ? 1 : -1) : ((i + j) % 2 === 1 ? 1 : -1)) * overlapY;
          else pushX = (absDx > 0.1 ? (dx >= 0 ? 1 : -1) : ((i + j) % 2 === 0 ? 1 : -1)) * overlapX;
          bi.x -= pushX * 0.5 * damp; bi.y -= pushY * 0.5 * damp;
          bj.x += pushX * 0.5 * damp; bj.y += pushY * 0.5 * damp;
        }
      }
    }
    if (!moved && iter > 8) break;
  }
}

/** Target positions (parent-local) for a declutter pass. Returns { target, message } where a
 * message means "nothing to do" (legacy toasts). */
export function computeDeclutter({ G, idx, vm, pos, ctx, ids, selNodes, selGroup, off }) {
  if (!ids && selGroup) { const gr = G.groups.find((x) => x.id === selGroup); if (gr && gr.nodeIds.length) ids = [...gr.nodeIds]; }
  if (ids && ids.length === 1) {
    const tp = pos.get(ids[0]);
    if (tp) {
      const overlapping = [...vm.visible].filter((oid) => {
        if (oid === ids[0]) return false;
        const op = pos.get(oid); if (!op) return false;
        return Math.abs(tp.x - op.x) < (tp.w + op.w) / 2 + 42 && Math.abs(tp.y - op.y) < (tp.h + op.h) / 2 + 30;
      });
      if (!overlapping.length) return { target: new Map(), message: 'Block has no overlapping neighbors' };
      ids = [ids[0], ...overlapping];
    }
  }
  const isSubset = Array.isArray(ids) && ids.length >= 2;
  const isMultiSel = !ids && selNodes.size > 1;
  const targetIds = isSubset ? ids : (isMultiSel ? [...selNodes] : [...vm.visible]);
  if (targetIds.length < 2) return { target: new Map(), message: 'Need at least 2 blocks to repel' };
  const nodes = targetIds.map((id) => idx.nodes.get(id)).filter(Boolean);
  if (nodes.length < 2) return { target: new Map() };
  const target = new Map();
  const box = (n) => pos.get(n.id) || { w: 140, h: 50 };

  if (isSubset || isMultiSel) {
    const boxes = nodes.map((n) => { const p = box(n); const o = off(n.parent); return { id: n.id, x: p.x !== undefined ? p.x : n.x + o.x, y: p.y !== undefined ? p.y : n.y + o.y, w: p.w || 140, h: p.h || 50, ox: o.x, oy: o.y }; });
    relax(boxes, 42, 30, 80, 0.7);
    for (const b of boxes) target.set(b.id, { x: Math.round(b.x - b.ox), y: Math.round(b.y - b.oy) });
    return { target };
  }

  // Global hierarchical declutter: within each container, within each group, then top-level entities.
  const containers = new Set();
  for (const id of vm.visible) { const n = idx.nodes.get(id); if (n) containers.add(n.parent || null); }
  for (const cid of containers) {
    const cNodes = [...vm.visible].map((id) => idx.nodes.get(id)).filter((n) => n && (n.parent || null) === cid);
    if (cNodes.length >= 2) {
      const boxes = cNodes.map((n) => { const p = box(n); return { id: n.id, x: n.x, y: n.y, w: p.w || 140, h: p.h || 50 }; });
      relax(boxes, 42, 30, 80, 0.7);
      for (const b of boxes) target.set(b.id, { x: Math.round(b.x), y: Math.round(b.y) });
    } else if (cNodes.length === 1) target.set(cNodes[0].id, { x: cNodes[0].x, y: cNodes[0].y });
  }
  for (const gr of vm.groups || []) {
    const grNodes = gr.nodeIds.map((id) => idx.nodes.get(id)).filter((n) => n && vm.visible.has(n.id));
    if (grNodes.length < 2) continue;
    const boxes = grNodes.map((n) => { const p = box(n); const t = target.get(n.id); return { id: n.id, x: t ? t.x : n.x, y: t ? t.y : n.y, w: p.w || 140, h: p.h || 50 }; });
    relax(boxes, 42, 30, 80, 0.7);
    for (const b of boxes) target.set(b.id, { x: Math.round(b.x), y: Math.round(b.y) });
  }

  const ents = [];
  const inAnyGroup = new Set((vm.groups || []).flatMap((gr) => gr.nodeIds));
  const worldOf = (id) => { const t = target.get(id), p = pos.get(id), n = idx.nodes.get(id); const o = off(n ? n.parent : null); return { x: t ? t.x + o.x : (p ? p.x : 0), y: t ? t.y + o.y : (p ? p.y : 0), w: p ? p.w : 140, h: p ? p.h : 50 }; };
  const bboxEnt = (ps, pad, top) => {
    const x1 = Math.min(...ps.map((p) => p.x - p.w / 2)), x2 = Math.max(...ps.map((p) => p.x + p.w / 2));
    const y1 = Math.min(...ps.map((p) => p.y - p.h / 2)), y2 = Math.max(...ps.map((p) => p.y + p.h / 2));
    const x = (x1 + x2) / 2, y = (y1 + y2) / 2 - top / 2;
    return { x, y, origX: x, origY: y, w: (x2 - x1) + pad * 2, h: (y2 - y1) + pad * 2 + top };
  };
  for (const f of vm.frames || []) { const ps = f.members.map(worldOf); if (ps.length) ents.push({ kind: 'frame', id: f.nodeId, ...bboxEnt(ps, 32, 26) }); }
  for (const gr of vm.groups || []) {
    if (gr.parentGroupId) continue;
    const kids = (G.groups || []).filter((x) => x.parentGroupId === gr.id).flatMap((x) => x.nodeIds);
    const memberIds = [...gr.nodeIds, ...kids].filter((id) => vm.visible.has(id));
    if (memberIds.length) ents.push({ kind: 'group', id: gr.id, memberIds, ...bboxEnt(memberIds.map(worldOf), 28, 24) });
  }
  for (const id of vm.visible) {
    const n = idx.nodes.get(id);
    if (n && (n.parent || null) === ctx && !inAnyGroup.has(n.id)) {
      const p = pos.get(id) || { w: 140, h: 50 }; const t = target.get(id);
      const x = t ? t.x : (p.x !== undefined ? p.x : n.x), y = t ? t.y : (p.y !== undefined ? p.y : n.y);
      ents.push({ kind: 'node', id: n.id, x, y, origX: x, origY: y, w: p.w || 140, h: p.h || 50 });
    }
  }
  if (ents.length >= 2) {
    for (let iter = 0; iter < 50; iter++) {
      let moved = false;
      for (let i = 0; i < ents.length; i++) {
        for (let j = i + 1; j < ents.length; j++) {
          const e1 = ents[i], e2 = ents[j];
          const dx = e2.x - e1.x, dy = e2.y - e1.y;
          const reqX = (e1.w + e2.w) / 2 + 54, reqY = (e1.h + e2.h) / 2 + 48;
          const absDx = Math.abs(dx), absDy = Math.abs(dy);
          if (absDx < reqX && absDy < reqY) {
            moved = true;
            const overlapX = reqX - absDx, overlapY = reqY - absDy;
            let pushX = 0, pushY = 0;
            if (overlapY / reqY <= overlapX / reqX) pushY = (absDy > 0.1 ? (dy >= 0 ? 1 : -1) : ((i + j) % 2 === 1 ? 1 : -1)) * overlapY;
            else pushX = (absDx > 0.1 ? (dx >= 0 ? 1 : -1) : ((i + j) % 2 === 0 ? 1 : -1)) * overlapX;
            e1.x -= pushX * 0.35; e1.y -= pushY * 0.35; e2.x += pushX * 0.35; e2.y += pushY * 0.35;
          }
        }
      }
      if (!moved && iter > 6) break;
    }
    for (const ent of ents) {
      const sx = ent.x - ent.origX, sy = ent.y - ent.origY;
      if (Math.abs(sx) <= 0.5 && Math.abs(sy) <= 0.5) continue;
      const shift = (id) => { const n = idx.nodes.get(id); if (!n) return; const cur = target.get(id) || { x: n.x, y: n.y }; target.set(id, { x: Math.round(cur.x + sx), y: Math.round(cur.y + sy) }); };
      if (ent.kind === 'frame') { const mn = idx.nodes.get(ent.id); if (mn) target.set(mn.id, { x: Math.round(mn.x + sx), y: Math.round(mn.y + sy) }); }
      else if (ent.kind === 'group') ent.memberIds.forEach(shift);
      else shift(ent.id);
    }
  }
  let maxChange = 0;
  for (const [id, to] of target) { const n = idx.nodes.get(id); if (n) maxChange = Math.max(maxChange, Math.hypot(to.x - n.x, to.y - n.y)); }
  if (maxChange < 2) return { target: new Map(), message: 'Blocks are already well spaced' };
  return { target };
}

/** Rest state for live drag repulsion (legacy buildDragRepulsionState): neighbours within 480 world
 * units of any mover, plus passive groups that move as one body. */
export function buildDragRepulsion({ idx, vm, pos, spatial, moverIds, off }) {
  const restPos = new Map(), nodeToGroup = new Map(), groupData = new Map();
  const nearby = new Set();
  for (const mid of moverIds) { const p = pos.get(mid); if (p) for (const id of spatial.nearby(p.x, p.y, 480)) nearby.add(id); }
  for (const sid of nearby) {
    if (!vm.visible.has(sid) || moverIds.has(sid)) continue;
    const sn = idx.nodes.get(sid), sp = pos.get(sid);
    if (!sn || !sp) continue;
    const o = off(sn.parent);
    restPos.set(sid, { wx: sp.x, wy: sp.y, ox: o.x, oy: o.y, w: sp.w, h: sp.h, currentWx: sp.x, currentWy: sp.y });
  }
  for (const gr of vm.groups || []) {
    if (gr.nodeIds.some((id) => moverIds.has(id))) continue;
    const members = gr.nodeIds.filter((id) => restPos.has(id));
    if (!members.length) continue;
    for (const mid of members) nodeToGroup.set(mid, gr.id);
    const ps = members.map((id) => restPos.get(id));
    const minX = Math.min(...ps.map((p) => p.wx - p.w / 2)), maxX = Math.max(...ps.map((p) => p.wx + p.w / 2));
    const minY = Math.min(...ps.map((p) => p.wy - p.h / 2)), maxY = Math.max(...ps.map((p) => p.wy + p.h / 2));
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2 - 11;
    groupData.set(gr.id, { members, w: (maxX - minX) + 48, h: (maxY - minY) + 48 + 22, restCx: cx, restCy: cy, currentCx: cx, currentCy: cy });
  }
  return { restPos, nodeToGroup, groupData, displaced: new Set() };
}

/** One frame of live repulsion (legacy applyDragRepulsion): pushes neighbours out of the movers'
 * zone with an eased spring back. Mutates the given node objects and `pos`; updates `rep.displaced`. */
export function applyDragRepulsion(rep, { movers, pos, nodes }) {
  if (!rep.restPos.size) return;
  const PAD_X = 32, PAD_Y = 24;
  let x1 = Infinity, x2 = -Infinity, y1 = Infinity, y2 = -Infinity;
  for (const id of movers) { const p = pos.get(id); if (!p) continue; x1 = Math.min(x1, p.x - p.w / 2); x2 = Math.max(x2, p.x + p.w / 2); y1 = Math.min(y1, p.y - p.h / 2); y2 = Math.max(y2, p.y + p.h / 2); }
  const mcx = (x1 + x2) / 2, mcy = (y1 + y2) / 2, mw = Math.max(30, x2 - x1), mh = Math.max(30, y2 - y1);
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  const push = (dx, dy, reqX, reqY) => {
    const zx = reqX * 1.35, zy = reqY * 1.35, ax = Math.abs(dx), ay = Math.abs(dy);
    if (ax >= zx || ay >= zy) return [0, 0];
    const sx = ax > 0.01 ? (dx > 0 ? 1 : -1) : (Math.random() > 0.5 ? 1 : -1);
    const sy = ay > 0.01 ? (dy > 0 ? 1 : -1) : (Math.random() > 0.5 ? 1 : -1);
    return [sx * Math.pow(clamp01((zx - ax) / zx), 1.4) * reqX * 0.7, sy * Math.pow(clamp01((zy - ay) / zy), 1.4) * reqY * 0.7];
  };
  const place = (sid, s, displaced) => {
    const n = nodes.get(sid), p = pos.get(sid);
    if (n) { n.x = Math.round(s.currentWx - s.ox); n.y = Math.round(s.currentWy - s.oy); }
    if (p) { p.x = Math.round(s.currentWx); p.y = Math.round(s.currentWy); }
    if (displaced) rep.displaced.add(sid); else rep.displaced.delete(sid);
  };
  for (const g of rep.groupData.values()) {
    const [px, py] = push(g.currentCx - mcx, g.currentCy - mcy, (mw + g.w) / 2 + PAD_X + 16, (mh + g.h) / 2 + PAD_Y + 16);
    g.currentCx += (g.restCx + px - g.currentCx) * 0.45;
    g.currentCy += (g.restCy + py - g.currentCy) * 0.45;
    const gx = g.currentCx - g.restCx, gy = g.currentCy - g.restCy;
    const displaced = Math.hypot(gx, gy) > 2;
    for (const mid of g.members) { const s = rep.restPos.get(mid); if (!s) continue; s.currentWx = s.wx + gx; s.currentWy = s.wy + gy; place(mid, s, displaced); }
  }
  for (const [sid, s] of rep.restPos) {
    if (rep.nodeToGroup.has(sid)) continue;
    let tx = 0, ty = 0;
    for (const id of movers) {
      const mp = pos.get(id); if (!mp) continue;
      const [px, py] = push(s.currentWx - mp.x, s.currentWy - mp.y, (mp.w + s.w) / 2 + PAD_X, (mp.h + s.h) / 2 + PAD_Y);
      tx += px; ty += py;
    }
    s.currentWx += (s.wx + tx - s.currentWx) * 0.45;
    s.currentWy += (s.wy + ty - s.currentWy) * 0.45;
    place(sid, s, Math.hypot(s.currentWx - s.wx, s.currentWy - s.wy) > 2);
  }
}

/* Canvas viewport math — pure, DOM-free where possible. One canonical world-coordinate system;
 * every pointer interaction converts screen → world through these helpers rather than mixing CSS
 * and graph coordinates ad hoc (see docs/react-rebuild/INTERACTION-CONTRACT.md). */

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 3;

export function clampZoom(k) { return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k)); }

/** Screen (client) point → world point, given the stage's screen-space rect and the viewport. */
export function screenToWorld(clientX, clientY, stageRect, viewport) {
  return { x: (clientX - stageRect.left - viewport.x) / viewport.zoom, y: (clientY - stageRect.top - viewport.y) / viewport.zoom };
}
export function worldToScreen(x, y, viewport) {
  return { x: x * viewport.zoom + viewport.x, y: y * viewport.zoom + viewport.y };
}

/** Zoom by `factor`, keeping the world point under (anchorX, anchorY) — in stage-local screen
 * coordinates — visually fixed. */
export function zoomAt(viewport, factor, anchorX, anchorY) {
  const next = clampZoom(viewport.zoom * factor);
  const ratio = next / viewport.zoom;
  return { x: anchorX - (anchorX - viewport.x) * ratio, y: anchorY - (anchorY - viewport.y) * ratio, zoom: next };
}

/** Viewport that fits `boxes` (world-space {x,y,w,h}, center-origin) inside a stage of the given
 * pixel size, with `margin` world-independent screen padding. Mirrors legacy Canvas.fit. */
export function fitViewport(boxes, stageWidth, stageHeight, margin = 64) {
  if (!boxes.length || stageWidth <= 0 || stageHeight <= 0) return { x: stageWidth / 2, y: stageHeight / 2, zoom: 1 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x - b.w / 2); maxX = Math.max(maxX, b.x + b.w / 2);
    minY = Math.min(minY, b.y - b.h / 2); maxY = Math.max(maxY, b.y + b.h / 2);
  }
  const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY);
  const zoom = clampZoom(Math.min((stageWidth - margin * 2) / w, (stageHeight - margin * 2) / h, 1.4));
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  return { x: stageWidth / 2 - cx * zoom, y: stageHeight / 2 - cy * zoom, zoom };
}

/** Rectangle-intersection test in world space, used for marquee selection. */
export function rectsIntersect(ax, ay, aw, ah, x1, y1, x2, y2) {
  return ax + aw / 2 >= x1 && ax - aw / 2 <= x2 && ay + ah / 2 >= y1 && ay - ah / 2 <= y2;
}

/** Which side of a rect a point falls nearest to ('l'|'r'|'t'|'b'), for anchoring an edge or
 * placing a quick-add ghost — same four-side model as the legacy canvas. */
export function nearestSide(rect, px, py) {
  const dl = Math.abs(px - (rect.x - rect.w / 2)), dr = Math.abs(px - (rect.x + rect.w / 2));
  const dt = Math.abs(py - (rect.y - rect.h / 2)), db = Math.abs(py - (rect.y + rect.h / 2));
  const m = Math.min(dl, dr, dt, db);
  return m === dl ? 'l' : m === dr ? 'r' : m === dt ? 't' : 'b';
}

const SIDE_POINT = {
  l: (r) => ({ x: r.x - r.w / 2, y: r.y }), r: (r) => ({ x: r.x + r.w / 2, y: r.y }),
  t: (r) => ({ x: r.x, y: r.y - r.h / 2 }), b: (r) => ({ x: r.x, y: r.y + r.h / 2 })
};

/** A soft cubic-bezier path between two node rects, choosing exit/entry sides from the board
 * direction with a fallback to whichever side faces the other node. `laneOffset` nudges parallel
 * edges between the same pair apart. Simpler than the legacy port-distribution router (see
 * docs/react-rebuild/PRODUCT-PARITY.md, "deferred visual polish") but every connection is exact —
 * only the curve's cosmetic shape differs. */
export function edgePath(a, b, direction = 'LR', laneOffset = 0, straight = false) {
  const horizontal = direction === 'LR' || direction === 'RL';
  let sSide, tSide;
  if (horizontal) { sSide = a.x <= b.x ? 'r' : 'l'; tSide = a.x <= b.x ? 'l' : 'r'; }
  else { sSide = a.y <= b.y ? 'b' : 't'; tSide = a.y <= b.y ? 't' : 'b'; }
  let p1 = SIDE_POINT[sSide](a), p2 = SIDE_POINT[tSide](b);
  const perp = horizontal ? { x: 0, y: 1 } : { x: 1, y: 0 };
  if (laneOffset) { p1 = { x: p1.x + perp.x * laneOffset, y: p1.y + perp.y * laneOffset }; p2 = { x: p2.x + perp.x * laneOffset, y: p2.y + perp.y * laneOffset }; }
  if (straight) return { d: `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`, mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }, end: p2, angle: Math.atan2(p2.y - p1.y, p2.x - p1.x) };
  const dist = Math.max(40, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.5);
  const c1 = horizontal ? { x: p1.x + (sSide === 'r' ? dist : -dist), y: p1.y } : { x: p1.x, y: p1.y + (sSide === 'b' ? dist : -dist) };
  const c2 = horizontal ? { x: p2.x + (tSide === 'l' ? -dist : dist), y: p2.y } : { x: p2.x, y: p2.y + (tSide === 't' ? -dist : dist) };
  const end = p2;
  // tangent at t=1 of the cubic, for the arrowhead's rotation
  const angle = Math.atan2(end.y - c2.y, end.x - c2.x);
  return { d: `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`, mid: cubicAt(p1, c1, c2, end, 0.5), end, angle };
}
function cubicAt(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y
  };
}

/** Cumulative position offset of an expanded-module chain from `parentId` up to (not including)
 * `ctx`. A node's own x/y are relative to its immediate parent module's local origin (see
 * GRAPHIR-CONTRACT.md, "Coordinate spaces"); when that parent is expanded inline (not collapsed)
 * rather than entered, its descendants must be shifted by every ancestor module-node's own
 * position to land in the current context's coordinate space. Ported from legacy Canvas.offsetOf. */
export function worldOffsetOf(idx, parentId, ctx, depth = 0) {
  if (!parentId || parentId === ctx || depth > 40) return { x: 0, y: 0 };
  const m = idx.modules.get(parentId); if (!m) return { x: 0, y: 0 };
  const mn = idx.nodes.get(m.nodeId); if (!mn) return { x: 0, y: 0 };
  const o = worldOffsetOf(idx, mn.parent || null, ctx, depth + 1);
  return { x: o.x + (mn.x || 0), y: o.y + (mn.y || 0) };
}

export { MIN_ZOOM, MAX_ZOOM };

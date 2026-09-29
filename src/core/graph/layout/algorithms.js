/* FlowBlocks core — Layout algorithms (layered, tree, radial, swimlanes, modules, cluster, smart, pack).
 * Ported verbatim from public/legacy/flowblocks.html (lines 2777–3464); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from '../namespace.js';

/* ============================================================================
 * LAYOUT — layered (Sugiyama-lite): cycle breaking, longest-path layering,
 * barycentric crossing reduction, centered coordinate assignment.
 * nodes: [{id,w,h}], edges: [{source,target}] → Map id→{x,y} (center coords)
 * ==========================================================================*/
/* LAYOUT-ENGINE:BEGIN */
FB.layout = (nodes, edges, dir, opts) => {
  const o = Object.assign({
    rankGap: 96, nodeGap: 36, componentGap: 60, groups: [],
    maxDummiesPerEdge: 24, groupStrength: 0.22
  }, opts || {});
  const allRes = new Map();
  const allRoutes = new Map();
  const finish = () => { allRes.routes = allRoutes; return allRes; };

  // Keep the first occurrence of an id. GraphIR normally guarantees unique ids, but
  // this makes layout safe to call while an import or edit is still being reconciled.
  const size = new Map();
  const ids = [];
  for (const n of (Array.isArray(nodes) ? nodes : [])) {
    if (!n || n.id === undefined || n.id === null || size.has(n.id)) continue;
    size.set(n.id, n);
    ids.push(n.id);
  }
  if (!ids.length) return finish();

  const horizontal = dir === 'LR' || dir === 'RL';
  const reverse = dir === 'RL' || dir === 'BT';
  const nodeGap = Number.isFinite(o.nodeGap) ? Math.max(0, o.nodeGap) : 36;
  const rankGap = Number.isFinite(o.rankGap) ? Math.max(0, o.rankGap) : 96;
  const componentGap = Number.isFinite(o.componentGap) ? Math.max(0, o.componentGap) : 60;
  const algorithm = String(o.algorithm || o.mode || 'layered').toLowerCase();

  const mirrorIfNeeded = () => {
    if (!reverse || !allRes.size) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of allRes.values()) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    for (const [id, p] of allRes) {
      allRes.set(id, horizontal
        ? { x: maxX - (p.x - minX), y: p.y }
        : { x: p.x, y: maxY - (p.y - minY) });
    }
    for (const [key, pts] of allRoutes) {
      allRoutes.set(key, pts.map((p) => (horizontal
        ? { x: maxX - (p.x - minX), y: p.y }
        : { x: p.x, y: maxY - (p.y - minY) })));
    }
  };

  // A deliberately cheap fallback for disconnected collections. It is exposed as
  // opts.mode/algorithm = 'grid' or 'pack' and keeps the layered algorithm as default.
  if (algorithm === 'grid' || algorithm === 'pack') {
    let maxW = 1, maxH = 1;
    for (const id of ids) {
      const n = size.get(id);
      maxW = Math.max(maxW, Number.isFinite(n.w) ? Math.max(1, n.w) : 120);
      maxH = Math.max(maxH, Number.isFinite(n.h) ? Math.max(1, n.h) : 48);
    }
    const aspect = (maxH + nodeGap) / Math.max(1, maxW + nodeGap);
    const columns = Math.max(1, Math.ceil(Math.sqrt(ids.length * aspect)));
    const rows = Math.ceil(ids.length / columns);
    const totalW = (columns - 1) * (maxW + nodeGap);
    const totalH = (rows - 1) * (maxH + nodeGap);
    for (let i = 0; i < ids.length; i++) {
      const column = i % columns;
      const row = Math.floor(i / columns);
      allRes.set(ids[i], {
        x: column * (maxW + nodeGap) - totalW / 2,
        y: row * (maxH + nodeGap) - totalH / 2
      });
    }
    mirrorIfNeeded();
    return finish();
  }

  const edgeRecords = [];
  for (let i = 0; i < (Array.isArray(edges) ? edges.length : 0); i++) {
    const edge = edges[i];
    if (!edge || !size.has(edge.source) || !size.has(edge.target) || edge.source === edge.target) continue;
    edgeRecords.push({
      source: edge.source,
      target: edge.target,
      edge,
      index: i,
      key: edge.id || `${edge.source}>${edge.target}`
    });
  }

  // Group ordering is a soft tie-breaker: it keeps peers together without moving a
  // group against the topology that defines the ranks.
  const groupMap = new Map();
  const groupOrder = new Map();
  if (Array.isArray(o.groups)) {
    for (let i = 0; i < o.groups.length; i++) {
      const group = o.groups[i];
      if (!group) continue;
      groupOrder.set(group.id, i);
      for (const nodeId of (Array.isArray(group.nodeIds) ? group.nodeIds : [])) {
        if (size.has(nodeId)) groupMap.set(nodeId, group.id);
      }
    }
  }
  const groupStrength = Number.isFinite(o.groupStrength)
    ? Math.max(0, Math.min(0.8, o.groupStrength)) : 0.22;

  // Build components and assign their edges in one pass. The previous implementation
  // filtered all edges for every component and used Array#includes on every edge.
  const compAdj = new Map();
  for (const id of ids) compAdj.set(id, []);
  for (const rec of edgeRecords) {
    compAdj.get(rec.source).push(rec.target);
    compAdj.get(rec.target).push(rec.source);
  }
  const componentOf = new Map();
  const components = [];
  for (const seed of ids) {
    if (componentOf.has(seed)) continue;
    const componentIndex = components.length;
    const component = [];
    const queue = [seed];
    componentOf.set(seed, componentIndex);
    for (let head = 0; head < queue.length; head++) {
      const id = queue[head];
      component.push(id);
      for (const neighbor of compAdj.get(id)) {
        if (!componentOf.has(neighbor)) {
          componentOf.set(neighbor, componentIndex);
          queue.push(neighbor);
        }
      }
    }
    components.push(component);
  }
  const componentEdges = components.map(() => []);
  for (const rec of edgeRecords) componentEdges[componentOf.get(rec.source)].push(rec);

  let compCrossOffset = 0;
  for (let componentIndex = 0; componentIndex < components.length; componentIndex++) {
    const compIds = components[componentIndex];
    const compEdges = componentEdges[componentIndex];

    // 1. Break feedback edges with an iterative DFS. Recursive traversal previously
    // overflowed the call stack for a 10,000-node chain or cycle.
    const adj = new Map();
    const originalInDegree = new Map();
    for (const id of compIds) { adj.set(id, []); originalInDegree.set(id, 0); }
    for (const rec of compEdges) {
      adj.get(rec.source).push(rec);
      originalInDegree.set(rec.target, originalInDegree.get(rec.target) + 1);
    }
    const traversalStarts = [];
    for (const id of compIds) if (originalInDegree.get(id) === 0) traversalStarts.push(id);
    for (const id of compIds) traversalStarts.push(id);

    const state = new Map(); // 1 = visiting, 2 = complete
    const reversedEdgeIndices = new Set();
    for (const start of traversalStarts) {
      if (state.has(start)) continue;
      state.set(start, 1);
      const stack = [{ id: start, next: 0 }];
      while (stack.length) {
        const frame = stack[stack.length - 1];
        const outgoing = adj.get(frame.id);
        if (frame.next >= outgoing.length) {
          state.set(frame.id, 2);
          stack.pop();
          continue;
        }
        const rec = outgoing[frame.next++];
        const targetState = state.get(rec.target) || 0;
        if (targetState === 1) {
          reversedEdgeIndices.add(rec.index);
        } else if (targetState === 0) {
          state.set(rec.target, 1);
          stack.push({ id: rec.target, next: 0 });
        }
      }
    }

    const dagOut = new Map();
    const dagIn = new Map();
    for (const id of compIds) { dagOut.set(id, []); dagIn.set(id, []); }
    for (const rec of compEdges) {
      const source = reversedEdgeIndices.has(rec.index) ? rec.target : rec.source;
      const target = reversedEdgeIndices.has(rec.index) ? rec.source : rec.target;
      dagOut.get(source).push({ target, rec });
      dagIn.get(target).push({ source, rec });
    }

    // 2. Topological order and longest-path ranks. Queue heads avoid Array#shift's
    // repeated reindexing cost; every edge is now processed a constant number of times.
    const inDegree = new Map();
    const ready = [];
    for (const id of compIds) {
      const degree = dagIn.get(id).length;
      inDegree.set(id, degree);
      if (degree === 0) ready.push(id);
    }
    const topoOrder = [];
    for (let head = 0; head < ready.length; head++) {
      const id = ready[head];
      topoOrder.push(id);
      for (const link of dagOut.get(id)) {
        const nextDegree = inDegree.get(link.target) - 1;
        inDegree.set(link.target, nextDegree);
        if (nextDegree === 0) ready.push(link.target);
      }
    }
    // This guard should not normally run after DFS cycle breaking, but still returns
    // a deterministic layout if malformed input leaves an unresolved cycle behind.
    if (topoOrder.length !== compIds.length) {
      const ordered = new Set(topoOrder);
      for (const id of compIds) if (!ordered.has(id)) topoOrder.push(id);
    }

    const rank = new Map();
    for (const id of compIds) rank.set(id, 0);
    for (const id of topoOrder) {
      const nextRank = rank.get(id) + 1;
      for (const link of dagOut.get(id)) {
        if (nextRank > rank.get(link.target)) rank.set(link.target, nextRank);
      }
    }
    // Preserve the original source tightening while avoiding transient arrays.
    for (let i = topoOrder.length - 1; i >= 0; i--) {
      const id = topoOrder[i];
      const outgoing = dagOut.get(id);
      if (dagIn.get(id).length || !outgoing.length) continue;
      let minChildRank = Infinity;
      for (const link of outgoing) minChildRank = Math.min(minChildRank, rank.get(link.target));
      if (Number.isFinite(minChildRank)) rank.set(id, Math.max(0, minChildRank - 1));
    }

    let maxRank = 0;
    for (const id of compIds) maxRank = Math.max(maxRank, rank.get(id));
    const layerNodes = Array.from({ length: maxRank + 1 }, () => []);
    for (const id of compIds) layerNodes[rank.get(id)].push(id);

    // 3. Normalize long edges with a bounded number of virtual nodes. A single edge
    // spanning 10,000 ranks used to allocate 9,999 dummies. Sampling keeps useful
    // routing anchors while bounding both memory and crossing-reduction work.
    const dummyNodes = new Set();
    const normalizedOut = new Map();
    const normalizedIn = new Map();
    for (const id of compIds) { normalizedOut.set(id, []); normalizedIn.set(id, []); }
    const addNormalized = (source, target) => {
      if (!normalizedOut.has(source)) normalizedOut.set(source, []);
      if (!normalizedIn.has(target)) normalizedIn.set(target, []);
      normalizedOut.get(source).push(target);
      normalizedIn.get(target).push(source);
    };
    const routeDummyIds = new Map();
    const directRouteFallbacks = [];
    const maxDummiesPerEdge = Number.isFinite(o.maxDummiesPerEdge)
      ? Math.max(0, Math.floor(o.maxDummiesPerEdge)) : 24;
    const maxDummyNodes = Number.isFinite(o.maxDummyNodes)
      ? Math.max(0, Math.floor(o.maxDummyNodes))
      : Math.max(2000, Math.min(30000, ids.length * 2));
    let dummyCount = 0;
    let dummySerial = 0;

    for (const rec of compEdges) {
      const sourceRank = rank.get(rec.source);
      const targetRank = rank.get(rec.target);
      if (sourceRank === targetRank) {
        addNormalized(rec.source, rec.target);
        continue;
      }
      const originalForward = sourceRank < targetRank;
      const lowId = originalForward ? rec.source : rec.target;
      const highId = originalForward ? rec.target : rec.source;
      const lowRank = originalForward ? sourceRank : targetRank;
      const highRank = originalForward ? targetRank : sourceRank;
      const interiorRanks = highRank - lowRank - 1;
      if (interiorRanks <= 0) {
        addNormalized(lowId, highId);
        continue;
      }

      const available = Math.max(0, maxDummyNodes - dummyCount);
      const wanted = Math.min(interiorRanks, maxDummiesPerEdge, available);
      if (!wanted) {
        addNormalized(lowId, highId);
        directRouteFallbacks.push({ key: rec.key, lowId, highId });
        continue;
      }

      const dummyRanks = [];
      const seenRanks = new Set();
      for (let i = 0; i < wanted; i++) {
        const sampledRank = Math.max(lowRank + 1, Math.min(highRank - 1,
          Math.round(lowRank + ((i + 1) * (highRank - lowRank)) / (wanted + 1))));
        if (!seenRanks.has(sampledRank)) { seenRanks.add(sampledRank); dummyRanks.push(sampledRank); }
      }
      dummyRanks.sort((a, b) => a - b);
      const dummies = [];
      let previous = lowId;
      for (const dummyRank of dummyRanks) {
        const dummyId = `\u0000fb-layout:${componentIndex}:${rec.index}:${dummySerial++}`;
        dummyNodes.add(dummyId);
        layerNodes[dummyRank].push(dummyId);
        dummies.push(dummyId);
        addNormalized(previous, dummyId);
        previous = dummyId;
        dummyCount++;
      }
      addNormalized(previous, highId);
      routeDummyIds.set(rec.key, originalForward ? dummies : dummies.slice().reverse());
    }

    // 4. Barycentric crossing reduction. Updating positions only for the layer that
    // changed removes the old O(layer-count × node-count) work inside every sweep.
    const pos = new Map();
    for (const layer of layerNodes) {
      for (let i = 0; i < layer.length; i++) pos.set(layer[i], i);
    }
    const barycenter = (id, neighbors) => {
      const list = neighbors.get(id);
      let total = 0, count = 0;
      if (list) {
        for (const neighbor of list) {
          const neighborPos = pos.get(neighbor);
          if (neighborPos !== undefined) { total += neighborPos; count++; }
        }
      }
      return count ? total / count : (pos.get(id) || 0);
    };
    const sortLayer = (rankIndex, neighbors) => {
      const layer = layerNodes[rankIndex];
      if (layer.length < 2) return;
      const entries = new Array(layer.length);
      const groupTotals = new Map();
      for (let i = 0; i < layer.length; i++) {
        const id = layer[i];
        const base = barycenter(id, neighbors);
        const groupId = groupMap.get(id);
        entries[i] = { id, base, order: i, groupId, score: base };
        if (groupId !== undefined) {
          const total = groupTotals.get(groupId) || { sum: 0, count: 0 };
          total.sum += base;
          total.count++;
          groupTotals.set(groupId, total);
        }
      }
      for (const entry of entries) {
        if (entry.groupId === undefined) continue;
        const total = groupTotals.get(entry.groupId);
        entry.score = entry.base * (1 - groupStrength) + (total.sum / total.count) * groupStrength;
      }
      entries.sort((a, b) => {
        const delta = a.score - b.score;
        if (Math.abs(delta) > 0.0001) return delta;
        const aGroup = a.groupId === undefined ? Number.MAX_SAFE_INTEGER : (groupOrder.get(a.groupId) ?? Number.MAX_SAFE_INTEGER);
        const bGroup = b.groupId === undefined ? Number.MAX_SAFE_INTEGER : (groupOrder.get(b.groupId) ?? Number.MAX_SAFE_INTEGER);
        return aGroup - bGroup || a.order - b.order;
      });
      for (let i = 0; i < entries.length; i++) {
        layer[i] = entries[i].id;
        pos.set(layer[i], i);
      }
    };
    const workNodeCount = compIds.length + dummyNodes.size;
    const crossingPasses = Number.isFinite(o.crossingPasses)
      ? Math.max(0, Math.floor(o.crossingPasses))
      : (workNodeCount <= 1500 ? 12 : (workNodeCount <= 5000 ? 6 : 3));
    for (let iteration = 0; iteration < crossingPasses; iteration++) {
      for (let r = 1; r <= maxRank; r++) sortLayer(r, normalizedIn);
      for (let r = maxRank - 1; r >= 0; r--) sortLayer(r, normalizedOut);
    }

    // 5. Balanced cross-axis assignment, expressed with loops instead of temporary
    // arrays so large layers do not generate garbage on every pass.
    const getNodeCrossSize = (id) => {
      if (dummyNodes.has(id)) return 24;
      const n = size.get(id);
      const value = horizontal ? n.h : n.w;
      return Number.isFinite(value) ? Math.max(1, value) : (horizontal ? 40 : 120);
    };
    const getNodeMainSize = (id) => {
      if (dummyNodes.has(id)) return 20;
      const n = size.get(id);
      const value = horizontal ? n.w : n.h;
      return Number.isFinite(value) ? Math.max(1, value) : (horizontal ? 150 : 50);
    };
    const cross = new Map();
    for (const layer of layerNodes) {
      let cursor = 0;
      for (const id of layer) {
        const nodeSize = getNodeCrossSize(id);
        cross.set(id, cursor + nodeSize / 2);
        cursor += nodeSize + nodeGap;
      }
      const shift = (cursor - nodeGap) / 2;
      for (const id of layer) cross.set(id, cross.get(id) - shift);
    }
    const coordinatePass = (rankIndex, neighbors) => {
      const layer = layerNodes[rankIndex];
      if (!layer.length) return;
      const wanted = new Array(layer.length);
      const placed = new Array(layer.length);
      let wantedSum = 0, placedSum = 0;
      for (let i = 0; i < layer.length; i++) {
        const id = layer[i];
        const list = neighbors.get(id);
        let total = 0, count = 0;
        if (list) {
          for (const neighbor of list) {
            const coordinate = cross.get(neighbor);
            if (coordinate !== undefined) { total += coordinate; count++; }
          }
        }
        const preferred = count ? total / count : cross.get(id);
        const nodeSize = getNodeCrossSize(id);
        const placedCoordinate = i
          ? Math.max(preferred, placed[i - 1] + getNodeCrossSize(layer[i - 1]) / 2 + nodeGap + nodeSize / 2)
          : preferred;
        wanted[i] = preferred;
        placed[i] = placedCoordinate;
        wantedSum += preferred;
        placedSum += placedCoordinate;
      }
      const shift = (wantedSum - placedSum) / layer.length;
      for (let i = 0; i < layer.length; i++) cross.set(layer[i], placed[i] + shift);
    };
    const coordinatePasses = Number.isFinite(o.coordinatePasses)
      ? Math.max(0, Math.floor(o.coordinatePasses))
      : (workNodeCount <= 1500 ? 8 : (workNodeCount <= 5000 ? 4 : 2));
    for (let iteration = 0; iteration < coordinatePasses; iteration++) {
      for (let r = 1; r <= maxRank; r++) coordinatePass(r, normalizedIn);
      for (let r = maxRank - 1; r >= 0; r--) coordinatePass(r, normalizedOut);
    }

    // 6. Convert layer/cross coordinates to the requested board direction.
    const layerSpan = new Array(layerNodes.length);
    for (let r = 0; r < layerNodes.length; r++) {
      let span = 0;
      let hasRealNode = false;
      for (const id of layerNodes[r]) {
        if (!size.has(id)) continue;
        span = Math.max(span, getNodeMainSize(id));
        hasRealNode = true;
      }
      layerSpan[r] = hasRealNode ? span : 40;
    }
    let mainCursor = 0;
    const dummyPositions = new Map();
    let minCompCross = Infinity, maxCompCross = -Infinity;
    for (let r = 0; r < layerNodes.length; r++) {
      const layer = layerNodes[r];
      const main = mainCursor + layerSpan[r] / 2;
      for (const id of layer) {
        const crossCoordinate = cross.get(id) + compCrossOffset;
        const crossSize = getNodeCrossSize(id);
        minCompCross = Math.min(minCompCross, crossCoordinate - crossSize / 2);
        maxCompCross = Math.max(maxCompCross, crossCoordinate + crossSize / 2);
        const point = horizontal ? { x: main, y: crossCoordinate } : { x: crossCoordinate, y: main };
        if (size.has(id)) allRes.set(id, point);
        else dummyPositions.set(id, point);
      }
      mainCursor += layerSpan[r] + rankGap;
    }
    for (const [key, dummyIds] of routeDummyIds) {
      const points = [];
      for (const dummyId of dummyIds) {
        const point = dummyPositions.get(dummyId);
        if (point) points.push(point);
      }
      if (points.length) allRoutes.set(key, points);
    }
    // When the dummy budget is exhausted, retain one inexpensive routing anchor so
    // the canvas does not need to infer a complex route for every long edge.
    for (const route of directRouteFallbacks) {
      if (allRoutes.has(route.key)) continue;
      const low = allRes.get(route.lowId);
      const high = allRes.get(route.highId);
      if (low && high) allRoutes.set(route.key, [{ x: (low.x + high.x) / 2, y: (low.y + high.y) / 2 }]);
    }
    if (maxCompCross > -Infinity && minCompCross < Infinity) {
      compCrossOffset += maxCompCross - minCompCross + componentGap;
    }
  }

  if (Array.isArray(o.groups) && o.groups.length && algorithm !== 'grid' && algorithm !== 'pack') {
    for (const group of o.groups) {
      const members = [];
      for (const nodeId of (Array.isArray(group.nodeIds) ? group.nodeIds : [])) {
        const p = allRes.get(nodeId);
        if (p) members.push(p);
      }
      if (members.length < 2) continue;
      let cx = 0, cy = 0;
      for (const p of members) { cx += p.x; cy += p.y; }
      cx /= members.length; cy /= members.length;
      const pull = 0.42;
      for (const p of members) {
        if (horizontal) p.y = p.y * (1 - pull) + cy * pull;
        else p.x = p.x * (1 - pull) + cx * pull;
      }
    }
  }

  if (components.length > 3 && algorithm !== 'grid' && algorithm !== 'pack') {
    const boxes = [];
    for (let i = 0; i < components.length; i++) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const id of components[i]) {
        const p = allRes.get(id); if (!p) continue;
        const n = size.get(id);
        const w = (n && Number.isFinite(n.w) ? n.w : 120);
        const h = (n && Number.isFinite(n.h) ? n.h : 48);
        minX = Math.min(minX, p.x - w / 2); maxX = Math.max(maxX, p.x + w / 2);
        minY = Math.min(minY, p.y - h / 2); maxY = Math.max(maxY, p.y + h / 2);
      }
      if (Number.isFinite(minX)) boxes.push({ i, minX, minY, w: maxX - minX, h: maxY - minY });
    }
    if (boxes.length > 3) {
      boxes.sort((a, b) => b.h - a.h || b.w - a.w);
      const maxRowW = Math.max(boxes[0].w, boxes.reduce((s, b) => s + b.w, 0) / Math.ceil(Math.sqrt(boxes.length)));
      let rowX = 0, rowY = 0, rowH = 0;
      const shifts = new Map();
      for (const box of boxes) {
        if (rowX > 0 && rowX + box.w > maxRowW) { rowY += rowH + componentGap; rowX = 0; rowH = 0; }
        shifts.set(box.i, { dx: rowX - box.minX, dy: rowY - box.minY });
        rowX += box.w + componentGap;
        rowH = Math.max(rowH, box.h);
      }
      for (let i = 0; i < components.length; i++) {
        const sh = shifts.get(i); if (!sh || (!sh.dx && !sh.dy)) continue;
        for (const id of components[i]) {
          const p = allRes.get(id); if (p) { p.x += sh.dx; p.y += sh.dy; }
        }
      }
      const edgeComp = new Map();
      for (let i = 0; i < componentEdges.length; i++) {
        for (const rec of componentEdges[i]) edgeComp.set(rec.key, i);
      }
      for (const [key, pts] of allRoutes) {
        const sh = shifts.get(edgeComp.get(key));
        if (sh && (sh.dx || sh.dy)) allRoutes.set(key, pts.map((p) => ({ x: p.x + sh.dx, y: p.y + sh.dy })));
      }
    }
  }

  mirrorIfNeeded();
  return finish();
};

FB.layoutTree = (nodes, edges, dir, opts) => {
  const o = Object.assign({ algorithm: 'layered', crossingPasses: 4, coordinatePasses: 3, groupStrength: 0.08 }, opts || {});
  return FB.layout(nodes, edges, dir, o);
};
FB.layoutRadial = (nodes, edges, dir, opts) => {
  const o = opts || {};
  const size = new Map((nodes || []).map((n) => [n.id, n]));
  const ids = [...size.keys()];
  const allRes = new Map();
  allRes.routes = new Map();
  if (!ids.length) return allRes;
  const centerId = o.centerId && size.has(o.centerId) ? o.centerId : ids[0];
  const adj = new Map(ids.map((id) => [id, []]));
  for (const e of (edges || [])) {
    if (!size.has(e.source) || !size.has(e.target) || e.source === e.target) continue;
    adj.get(e.source).push(e.target);
    adj.get(e.target).push(e.source);
  }
  const dist = new Map([[centerId, 0]]);
  const q = [centerId];
  for (let head = 0; head < q.length; head++) {
    const id = q[head];
    for (const n of adj.get(id)) if (!dist.has(n)) { dist.set(n, dist.get(id) + 1); q.push(n); }
  }
  const rings = new Map();
  for (const id of ids) {
    const d = dist.has(id) ? dist.get(id) : 0;
    if (!rings.has(d)) rings.set(d, []);
    rings.get(d).push(id);
  }
  const gap = Number.isFinite(o.rankGap) ? o.rankGap : 110;
  for (const [d, ring] of rings) {
    const radius = d * gap;
    if (!d) { allRes.set(ring[0], { x: 0, y: 0 }); continue; }
    for (let i = 0; i < ring.length; i++) {
      const a = (i / ring.length) * Math.PI * 2 - Math.PI / 2;
      allRes.set(ring[i], { x: Math.cos(a) * radius, y: Math.sin(a) * radius });
    }
  }
  return allRes;
};
FB.layoutSwimlanes = (nodes, edges, dir, opts) => {
  const o = opts || {};
  const field = o.laneField || 'owner';
  const size = new Map((nodes || []).map((n) => [n.id, n]));
  const lanes = new Map();
  for (const n of (nodes || [])) {
    let key = '';
    if (field === 'group' && Array.isArray(o.groups)) {
      const g = o.groups.find((gr) => (gr.nodeIds || []).includes(n.id));
      key = g ? g.name : '';
    } else key = (n[field] || '') + '';
    if (!lanes.has(key)) lanes.set(key, []);
    lanes.get(key).push(n);
  }
  const horizontal = dir === 'LR' || dir === 'RL';
  const allRes = new Map();
  allRes.routes = new Map();
  const laneGap = Number.isFinite(o.laneGap) ? o.laneGap : 180;
  let offset = 0;
  for (const [, members] of lanes) {
    const ids = new Set(members.map((n) => n.id));
    const subEdges = (edges || []).filter((e) => ids.has(e.source) && ids.has(e.target));
    const lay = FB.layout(members, subEdges, dir, Object.assign({}, o, { algorithm: 'layered' }));
    for (const [id, p] of lay) {
      allRes.set(id, horizontal ? { x: p.x, y: p.y + offset } : { x: p.x + offset, y: p.y });
    }
    if (lay.routes) {
      for (const [key, pts] of lay.routes) {
        allRes.routes.set(key, pts.map((p) => (horizontal ? { x: p.x, y: p.y + offset } : { x: p.x + offset, y: p.y })));
      }
    }
    offset += laneGap;
  }
  return allRes;
};
FB.layoutModuleOverview = (nodes, edges, dir, opts) => {
  const o = Object.assign({}, opts || {}, { rankGap: 140, nodeGap: 56, algorithm: 'layered' });
  return FB.layout(nodes, edges, dir, o);
};
FB.layoutCluster = (nodes, edges, dir, opts) => {
  const o = opts || {};
  const size = new Map((nodes || []).map((n) => [n.id, n]));
  const ids = [...size.keys()];
  const allRes = new Map();
  allRes.routes = new Map();
  if (!ids.length) return allRes;
  const seed = FB.layout(nodes, edges, dir, Object.assign({}, o, { algorithm: 'layered', crossingPasses: 2, coordinatePasses: 2 }));
  for (const [id, p] of seed) allRes.set(id, { x: p.x, y: p.y });
  const adj = new Map(ids.map((id) => [id, []]));
  for (const e of (edges || [])) {
    if (!size.has(e.source) || !size.has(e.target) || e.source === e.target) continue;
    adj.get(e.source).push(e.target);
    adj.get(e.target).push(e.source);
  }
  const passes = Math.min(40, Number.isFinite(o.forcePasses) ? o.forcePasses : (ids.length > 3000 ? 8 : 18));
  for (let iter = 0; iter < passes; iter++) {
    const next = new Map();
    for (const id of ids) {
      const p = allRes.get(id);
      let fx = 0, fy = 0;
      for (const nb of adj.get(id)) {
        const q = allRes.get(nb);
        fx += (q.x - p.x) * 0.04; fy += (q.y - p.y) * 0.04;
      }
      next.set(id, { x: p.x + fx, y: p.y + fy });
    }
    for (const [id, p] of next) allRes.set(id, p);
  }
  if (seed.routes) allRes.routes = seed.routes;
  return allRes;
};
FB.layoutSmart = (nodes, edges, dir, opts) => {
  const o = opts || {};
  const n = (nodes || []).length;
  const e = (edges || []).length;
  if (!n) return FB.layout(nodes, edges, dir, o);
  const ratio = e / Math.max(1, n);
  if (e === 0 || ratio < 0.15) return FB.layout(nodes, edges, dir, Object.assign({}, o, { algorithm: 'pack' }));
  if (o.laneField) return FB.layoutSwimlanes(nodes, edges, dir, o);
  if (o.centerId) return FB.layoutRadial(nodes, edges, dir, o);
  if (ratio < 1.05 && n > 8) return FB.layoutTree(nodes, edges, dir, o);
  return FB.layout(nodes, edges, dir, Object.assign({}, o, { algorithm: 'layered' }));
};
FB.runLayout = (algorithm, nodes, edges, dir, opts) => {
  const key = String(algorithm || 'smart').toLowerCase();
  if (key === 'tree' || key === 'compact-tree') return FB.layoutTree(nodes, edges, dir, opts);
  if (key === 'radial') return FB.layoutRadial(nodes, edges, dir, opts);
  if (key === 'swimlanes' || key === 'lanes') return FB.layoutSwimlanes(nodes, edges, dir, opts);
  if (key === 'modules' || key === 'module-overview') return FB.layoutModuleOverview(nodes, edges, dir, opts);
  if (key === 'cluster' || key === 'network') return FB.layoutCluster(nodes, edges, dir, opts);
  if (key === 'grid' || key === 'pack') return FB.layout(nodes, edges, dir, Object.assign({}, opts, { algorithm: key }));
  if (key === 'smart' || key === 'auto') return FB.layoutSmart(nodes, edges, dir, opts);
  return FB.layout(nodes, edges, dir, Object.assign({}, opts, { algorithm: 'layered' }));
};
/* LAYOUT-ENGINE:END */

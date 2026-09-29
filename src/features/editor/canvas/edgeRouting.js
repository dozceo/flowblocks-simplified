/* Edge geometry — ported verbatim from the legacy Canvas (public/legacy/flowblocks.html lines
 * 5750–5907 computeEdgePorts…edgeGeomCurved and 5909–6241 edgeGeomStraight). Pure given a position
 * map and a spatial index, so it lives outside React. createEdgeRouter() binds this.pos/this.spatial
 * the same way the legacy Canvas object did; do not "clean up" the bodies — they are the spec. */

export function createEdgeRouter(pos, spatial) {
  return {
    pos, spatial,
    computeEdgePorts(edges, dir = 'LR') {
      const isHoriz = dir === 'LR' || dir === 'RL';
      const outEdges = new Map();
      const inEdges = new Map();

      for (const de of edges) {
        if (!outEdges.has(de.source)) outEdges.set(de.source, []);
        outEdges.get(de.source).push(de);
        if (!inEdges.has(de.target)) inEdges.set(de.target, []);
        inEdges.get(de.target).push(de);
      }

      const sourcePortOffsets = new Map();
      const targetPortOffsets = new Map();

      for (const [nid, list] of outEdges) {
        const p = this.pos.get(nid);
        if (!p || list.length <= 1) {
          if (list.length === 1) {
            sourcePortOffsets.set(list[0].edgeId, 0);
            sourcePortOffsets.set(list[0].id, 0);
          }
          continue;
        }
        list.sort((e1, e2) => {
          const t1 = this.pos.get(e1.target) || { x: 0, y: 0 };
          const t2 = this.pos.get(e2.target) || { x: 0, y: 0 };
          return isHoriz ? (t1.y - t2.y) : (t1.x - t2.x);
        });
        const crossSpan = isHoriz ? Math.max(14, p.h - 20) : Math.max(14, p.w - 24);
        const step = Math.min(16, crossSpan / (list.length - 1));
        const start = -((list.length - 1) * step) / 2;
        list.forEach((e, idx) => {
          const off = start + idx * step;
          sourcePortOffsets.set(e.edgeId, off);
          sourcePortOffsets.set(e.id, off);
        });
      }

      for (const [nid, list] of inEdges) {
        const p = this.pos.get(nid);
        if (!p || list.length <= 1) {
          if (list.length === 1) {
            targetPortOffsets.set(list[0].edgeId, 0);
            targetPortOffsets.set(list[0].id, 0);
          }
          continue;
        }
        list.sort((e1, e2) => {
          const s1 = this.pos.get(e1.source) || { x: 0, y: 0 };
          const s2 = this.pos.get(e2.source) || { x: 0, y: 0 };
          return isHoriz ? (s1.y - s2.y) : (s1.x - s2.x);
        });
        const crossSpan = isHoriz ? Math.max(14, p.h - 20) : Math.max(14, p.w - 24);
        const step = Math.min(16, crossSpan / (list.length - 1));
        const start = -((list.length - 1) * step) / 2;
        list.forEach((e, idx) => {
          const off = start + idx * step;
          targetPortOffsets.set(e.edgeId, off);
          targetPortOffsets.set(e.id, off);
        });
      }

      return { sourcePortOffsets, targetPortOffsets };
    },

    simplifyPoints(pts) {
      const res = [];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (res.length > 0) {
          const prev = res[res.length - 1];
          if (Math.abs(p.x - prev.x) < 1.5 && Math.abs(p.y - prev.y) < 1.5) continue;
          if (res.length >= 2) {
            const pprev = res[res.length - 2];
            const dir1x = Math.sign(Math.round(prev.x - pprev.x)), dir1y = Math.sign(Math.round(prev.y - pprev.y));
            const dir2x = Math.sign(Math.round(p.x - prev.x)), dir2y = Math.sign(Math.round(p.y - prev.y));
            if (dir1x === dir2x && dir1y === dir2y) {
              res[res.length - 1] = p;
              continue;
            }
          }
        }
        res.push(p);
      }
      return res;
    },

    buildOrthogonalPath(pts, maxRadius = 8) {
      const p = this.simplifyPoints(pts);
      if (p.length < 2) return { d: '', mx: 0, my: 0 };
      if (p.length === 2) {
        return {
          d: `M${p[0].x.toFixed(1)},${p[0].y.toFixed(1)} L${p[1].x.toFixed(1)},${p[1].y.toFixed(1)}`,
          mx: (p[0].x + p[1].x) / 2,
          my: (p[0].y + p[1].y) / 2
        };
      }
      let totalLen = 0;
      const lens = [];
      for (let i = 0; i < p.length - 1; i++) {
        const l = Math.hypot(p[i+1].x - p[i].x, p[i+1].y - p[i].y);
        lens.push(l);
        totalLen += l;
      }
      let half = totalLen / 2;
      let mx = p[0].x, my = p[0].y;
      for (let i = 0; i < lens.length; i++) {
        if (half <= lens[i] || i === lens.length - 1) {
          const t = lens[i] > 0 ? half / lens[i] : 0;
          mx = p[i].x + (p[i+1].x - p[i].x) * t;
          my = p[i].y + (p[i+1].y - p[i].y) * t;
          break;
        }
        half -= lens[i];
      }

      let d = `M${p[0].x.toFixed(1)},${p[0].y.toFixed(1)}`;
      for (let i = 1; i < p.length - 1; i++) {
        const prev = p[i - 1], cur = p[i], next = p[i + 1];
        const len1 = lens[i - 1], len2 = lens[i];
        const r = Math.min(maxRadius, len1 / 2, len2 / 2);
        if (r < 1) {
          d += ` L${cur.x.toFixed(1)},${cur.y.toFixed(1)}`;
        } else {
          const inX = cur.x - Math.sign(cur.x - prev.x) * r;
          const inY = cur.y - Math.sign(cur.y - prev.y) * r;
          const outX = cur.x + Math.sign(next.x - cur.x) * r;
          const outY = cur.y + Math.sign(next.y - cur.y) * r;
          d += ` L${inX.toFixed(1)},${inY.toFixed(1)}`;
          d += ` Q${cur.x.toFixed(1)},${cur.y.toFixed(1)} ${outX.toFixed(1)},${outY.toFixed(1)}`;
        }
      }
      d += ` L${p[p.length - 1].x.toFixed(1)},${p[p.length - 1].y.toFixed(1)}`;
      return { d, mx, my };
    },

    edgeGeomCurved(a, b, lane, edge, dir, waypoints) {
      const dx = b.x - a.x, dy = b.y - a.y;
      const prefH = dir === 'LR' || dir === 'RL';
      const gapX = Math.abs(dx) - (a.w + b.w) / 2, gapY = Math.abs(dy) - (a.h + b.h) / 2;
      const horiz = prefH ? gapX + 30 > gapY : !(gapY + 30 > gapX);
      const off = (lane || 0) * 16;
      let sx, sy, tx, ty, c1x, c1y, c2x, c2y;
      if (horiz) {
        const sg = dx >= 0 ? 1 : -1;
        sx = a.x + sg * a.w / 2; sy = a.y + off; tx = b.x - sg * b.w / 2; ty = b.y + off;
        const c = Math.max(28, Math.abs(tx - sx) * 0.5);
        c1x = sx + sg * c; c1y = sy; c2x = tx - sg * c; c2y = ty;
      } else {
        const sg = dy >= 0 ? 1 : -1;
        sx = a.x + off; sy = a.y + sg * a.h / 2; tx = b.x + off; ty = b.y - sg * b.h / 2;
        const c = Math.max(24, Math.abs(ty - sy) * 0.5);
        c1x = sx; c1y = sy + sg * c; c2x = tx; c2y = ty - sg * c;
      }
      const mx = (sx + 3 * c1x + 3 * c2x + tx) / 8, my = (sy + 3 * c1y + 3 * c2y + ty) / 8;
      return { d: `M${sx.toFixed(1)},${sy.toFixed(1)} C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${tx.toFixed(1)},${ty.toFixed(1)}`, mx, my, sx, sy, tx, ty };
    },

    edgeGeomStraight(a, b, lane = 0, edge = null, dir = 'LR', waypoints = null, sPortOff = 0, tPortOff = 0) {
      const isHoriz = dir === 'LR' || dir === 'RL';
      const aW = a.w || 140, aH = a.h || 50;
      const bW = b.w || 140, bH = b.h || 50;

      // 1. Self Loop
      if ((a.id && b.id && a.id === b.id) || (Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1)) {
        const sx = a.x + aW / 2;
        const sy = a.y - 12 + sPortOff;
        const loopR = a.x + aW / 2 + 28 + Math.abs(lane || 0) * 12;
        const loopB = a.y + aH / 2 + 20 + Math.abs(lane || 0) * 12;
        const tx = a.x + tPortOff;
        const ty = a.y + aH / 2;
        const pts = [
          { x: sx, y: sy },
          { x: loopR, y: sy },
          { x: loopR, y: loopB },
          { x: tx, y: loopB },
          { x: tx, y: ty }
        ];
        return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
      }

      // 2. Waypoints from layout
      if (waypoints && waypoints.length > 0) {
        let sx, sy, tx, ty;
        if (isHoriz) {
          const sDir = dir === 'RL' ? -1 : 1;
          sx = a.x + sDir * aW / 2;
          sy = a.y + sPortOff;
          tx = b.x - sDir * bW / 2;
          ty = b.y + tPortOff;
        } else {
          const sDir = dir === 'BT' ? -1 : 1;
          sx = a.x + sPortOff;
          sy = a.y + sDir * aH / 2;
          tx = b.x + tPortOff;
          ty = b.y - sDir * bH / 2;
        }

        const pts = [{ x: sx, y: sy }];
        let cur = { x: sx, y: sy };
        for (const wp of waypoints) {
          if (isHoriz) {
            pts.push({ x: wp.x, y: cur.y });
            pts.push({ x: wp.x, y: wp.y });
          } else {
            pts.push({ x: cur.x, y: wp.y });
            pts.push({ x: wp.x, y: wp.y });
          }
          cur = wp;
        }
        if (isHoriz) {
          pts.push({ x: cur.x, y: ty });
          pts.push({ x: tx, y: ty });
        } else {
          pts.push({ x: tx, y: cur.y });
          pts.push({ x: tx, y: ty });
        }
        return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
      }

      const corridor = this.spatial && this.spatial.items.size
        ? [...this.spatial.query(Math.min(a.x, b.x) - 80, Math.min(a.y, b.y) - 80, Math.max(a.x, b.x) + 80, Math.max(a.y, b.y) + 80)]
            .map((id) => this.pos.get(id)).filter(Boolean)
        : ((this.pos && [...this.pos.values()]) || []);
      const allNodes = corridor;

      // 3. Directional Adaptive Orthogonal Routing
      if (dir === 'LR') {
        const aR = a.x + aW / 2, aL = a.x - aW / 2;
        const bR = b.x + bW / 2, bL = b.x - bW / 2;
        const aT = a.y - aH / 2, aB = a.y + aH / 2;
        const bT = b.y - bH / 2, bB = b.y + bH / 2;

        // Forward Edge (B is to the right of A)
        if (bL >= aR - 10) {
          const sx = aR, sy = a.y + sPortOff;
          const tx = bL, ty = b.y + tPortOff;

          if (Math.abs(sy - ty) < 2) {
            const hasBlock = allNodes.some((n) => {
              if ((n.id && (n.id === a.id || n.id === b.id)) || (Math.abs(n.x - a.x) < 1 && Math.abs(n.y - a.y) < 1) || (Math.abs(n.x - b.x) < 1 && Math.abs(n.y - b.y) < 1)) return false;
              const nL = n.x - (n.w || 140)/2, nR = n.x + (n.w || 140)/2;
              const nT = n.y - (n.h || 50)/2, nB = n.y + (n.h || 50)/2;
              return nL > aR && nR < bL && nT <= sy + 8 && nB >= sy - 8;
            });
            if (!hasBlock) {
              return { ...this.buildOrthogonalPath([{ x: sx, y: sy }, { x: tx, y: ty }], 8), sx, sy, tx, ty };
            }
          }

          let channelX = (sx + tx) / 2 + sPortOff * 0.5;
          channelX = Math.max(sx + 18, Math.min(tx - 18, channelX));

          const pts = [
            { x: sx, y: sy },
            { x: channelX, y: sy },
            { x: channelX, y: ty },
            { x: tx, y: ty }
          ];
          return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
        }

        // Vertical neighbor in same column
        if (Math.abs(b.x - a.x) < (aW + bW) / 2 - 10) {
          if (b.y >= a.y) {
            const sx = a.x + sPortOff, sy = aB;
            const tx = b.x + tPortOff, ty = bT;
            if (Math.abs(sx - tx) < 2) {
              return { ...this.buildOrthogonalPath([{ x: sx, y: sy }, { x: tx, y: ty }], 8), sx, sy, tx, ty };
            }
            const midY = (sy + ty) / 2;
            const pts = [
              { x: sx, y: sy },
              { x: sx, y: midY },
              { x: tx, y: midY },
              { x: tx, y: ty }
            ];
            return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
          } else {
            const sx = a.x + sPortOff, sy = aT;
            const tx = b.x + tPortOff, ty = bB;
            if (Math.abs(sx - tx) < 2) {
              return { ...this.buildOrthogonalPath([{ x: sx, y: sy }, { x: tx, y: ty }], 8), sx, sy, tx, ty };
            }
            const midY = (sy + ty) / 2;
            const pts = [
              { x: sx, y: sy },
              { x: sx, y: midY },
              { x: tx, y: midY },
              { x: tx, y: ty }
            ];
            return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
          }
        }

        // Backward Feedback Edge (B is behind A in LR flow)
        const allTops = allNodes.map((n) => n.y - (n.h || 50)/2);
        const allBottoms = allNodes.map((n) => n.y + (n.h || 50)/2);
        const minDTop = allTops.length ? Math.min(...allTops) : Math.min(aT, bT);
        const maxDBottom = allBottoms.length ? Math.max(...allBottoms) : Math.max(aB, bB);

        const distToTop = Math.abs(a.y - minDTop) + Math.abs(b.y - minDTop);
        const distToBottom = Math.abs(maxDBottom - a.y) + Math.abs(maxDBottom - b.y);
        const routeAbove = distToTop <= distToBottom;

        if (routeAbove) {
          const sx = a.x + sPortOff, sy = aT;
          const tx = b.x + tPortOff, ty = bT;
          const gutterY = minDTop - 32 - Math.abs(lane || 0) * 14;
          const pts = [
            { x: sx, y: sy },
            { x: sx, y: gutterY },
            { x: tx, y: gutterY },
            { x: tx, y: ty }
          ];
          return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
        } else {
          const sx = a.x + sPortOff, sy = aB;
          const tx = b.x + tPortOff, ty = bB;
          const gutterY = maxDBottom + 32 + Math.abs(lane || 0) * 14;
          const pts = [
            { x: sx, y: sy },
            { x: sx, y: gutterY },
            { x: tx, y: gutterY },
            { x: tx, y: ty }
          ];
          return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
        }
      }

      if (dir === 'TB') {
        const aR = a.x + aW / 2, aL = a.x - aW / 2;
        const bR = b.x + bW / 2, bL = b.x - bW / 2;
        const aT = a.y - aH / 2, aB = a.y + aH / 2;
        const bT = b.y - bH / 2, bB = b.y + bH / 2;

        // Forward Edge (B is below A)
        if (bT >= aB - 10) {
          const sx = a.x + sPortOff, sy = aB;
          const tx = b.x + tPortOff, ty = bT;

          if (Math.abs(sx - tx) < 2) {
            const hasBlock = allNodes.some((n) => {
              if ((n.id && (n.id === a.id || n.id === b.id)) || (Math.abs(n.x - a.x) < 1 && Math.abs(n.y - a.y) < 1) || (Math.abs(n.x - b.x) < 1 && Math.abs(n.y - b.y) < 1)) return false;
              const nL = n.x - (n.w || 140)/2, nR = n.x + (n.w || 140)/2;
              const nT = n.y - (n.h || 50)/2, nB = n.y + (n.h || 50)/2;
              return nT > aB && nB < bT && nL <= sx + 8 && nR >= sx - 8;
            });
            if (!hasBlock) {
              return { ...this.buildOrthogonalPath([{ x: sx, y: sy }, { x: tx, y: ty }], 8), sx, sy, tx, ty };
            }
          }

          let channelY = (sy + ty) / 2 + sPortOff * 0.5;
          channelY = Math.max(sy + 18, Math.min(ty - 18, channelY));

          const pts = [
            { x: sx, y: sy },
            { x: sx, y: channelY },
            { x: tx, y: channelY },
            { x: tx, y: ty }
          ];
          return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
        }

        // Horizontal neighbor in same row
        if (Math.abs(b.y - a.y) < (aH + bH) / 2 - 10) {
          if (b.x >= a.x) {
            const sx = aR, sy = a.y + sPortOff;
            const tx = bL, ty = b.y + tPortOff;
            const midX = (sx + tx) / 2;
            const pts = [{ x: sx, y: sy }, { x: midX, y: sy }, { x: midX, y: ty }, { x: tx, y: ty }];
            return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
          } else {
            const sx = aL, sy = a.y + sPortOff;
            const tx = bR, ty = b.y + tPortOff;
            const midX = (sx + tx) / 2;
            const pts = [{ x: sx, y: sy }, { x: midX, y: sy }, { x: midX, y: ty }, { x: tx, y: ty }];
            return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
          }
        }

        // Backward in TB (B is above A)
        const allLefts = allNodes.map((n) => n.x - (n.w || 140)/2);
        const allRights = allNodes.map((n) => n.x + (n.w || 140)/2);
        const minDLeft = allLefts.length ? Math.min(...allLefts) : Math.min(aL, bL);
        const maxDRight = allRights.length ? Math.max(...allRights) : Math.max(aR, bR);

        const distToLeft = Math.abs(a.x - minDLeft) + Math.abs(b.x - minDLeft);
        const distToRight = Math.abs(maxDRight - a.x) + Math.abs(maxDRight - b.x);
        const routeLeft = distToLeft <= distToRight;

        if (routeLeft) {
          const sx = aL, sy = a.y + sPortOff;
          const tx = bL, ty = b.y + tPortOff;
          const gutterX = minDLeft - 32 - Math.abs(lane || 0) * 14;
          const pts = [
            { x: sx, y: sy },
            { x: gutterX, y: sy },
            { x: gutterX, y: ty },
            { x: tx, y: ty }
          ];
          return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
        } else {
          const sx = aR, sy = a.y + sPortOff;
          const tx = bR, ty = b.y + tPortOff;
          const gutterX = maxDRight + 32 + Math.abs(lane || 0) * 14;
          const pts = [
            { x: sx, y: sy },
            { x: gutterX, y: sy },
            { x: gutterX, y: ty },
            { x: tx, y: ty }
          ];
          return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
        }
      }

      if (dir === 'RL') {
        const aR = a.x + aW / 2, aL = a.x - aW / 2;
        const bR = b.x + bW / 2, bL = b.x - bW / 2;
        const aT = a.y - aH / 2, aB = a.y + aH / 2;
        const bT = b.y - bH / 2, bB = b.y + bH / 2;

        if (bL <= aR + 10) {
          const sx = aL, sy = a.y + sPortOff;
          const tx = bR, ty = b.y + tPortOff;

          if (Math.abs(sy - ty) < 2) {
            return { ...this.buildOrthogonalPath([{ x: sx, y: sy }, { x: tx, y: ty }], 8), sx, sy, tx, ty };
          }

          let channelX = (sx + tx) / 2 + sPortOff * 0.5;
          channelX = Math.min(sx - 18, Math.max(tx + 18, channelX));

          const pts = [
            { x: sx, y: sy },
            { x: channelX, y: sy },
            { x: channelX, y: ty },
            { x: tx, y: ty }
          ];
          return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
        }

        // Backward in RL
        const allTops = allNodes.map((n) => n.y - (n.h || 50)/2);
        const minDTop = allTops.length ? Math.min(...allTops) : Math.min(aT, bT);
        const sx = a.x + sPortOff, sy = aT;
        const tx = b.x + tPortOff, ty = bT;
        const gutterY = minDTop - 32 - Math.abs(lane || 0) * 14;
        const pts = [{ x: sx, y: sy }, { x: sx, y: gutterY }, { x: tx, y: gutterY }, { x: tx, y: ty }];
        return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
      }

      if (dir === 'BT') {
        const aR = a.x + aW / 2, aL = a.x - aW / 2;
        const bR = b.x + bW / 2, bL = b.x - bW / 2;
        const aT = a.y - aH / 2, aB = a.y + aH / 2;
        const bT = b.y - bH / 2, bB = b.y + bH / 2;

        if (bB <= aT + 10) {
          const sx = a.x + sPortOff, sy = aT;
          const tx = b.x + tPortOff, ty = bB;

          if (Math.abs(sx - tx) < 2) {
            return { ...this.buildOrthogonalPath([{ x: sx, y: sy }, { x: tx, y: ty }], 8), sx, sy, tx, ty };
          }

          let channelY = (sy + ty) / 2 + sPortOff * 0.5;
          channelY = Math.min(sy - 18, Math.max(ty + 18, channelY));

          const pts = [
            { x: sx, y: sy },
            { x: sx, y: channelY },
            { x: tx, y: channelY },
            { x: tx, y: ty }
          ];
          return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
        }

        // Backward in BT
        const allLefts = allNodes.map((n) => n.x - (n.w || 140)/2);
        const minDLeft = allLefts.length ? Math.min(...allLefts) : Math.min(aL, bL);
        const sx = aL, sy = a.y + sPortOff;
        const tx = bL, ty = b.y + tPortOff;
        const gutterX = minDLeft - 32 - Math.abs(lane || 0) * 14;
        const pts = [{ x: sx, y: sy }, { x: gutterX, y: sy }, { x: gutterX, y: ty }, { x: tx, y: ty }];
        return { ...this.buildOrthogonalPath(pts, 8), sx, sy, tx, ty };
      }

      return this.edgeGeomCurved(a, b, lane, edge, dir, waypoints);
    },
  };
}

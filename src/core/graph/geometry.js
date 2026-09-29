/* FlowBlocks core — block geometry and first-placement of unpositioned blocks.
 * Ported from the legacy Canvas.nodeSize / Canvas.ensurePositions, which were pure apart from
 * DOM text measurement and Settings reads. Both now arrive as options, so this stays DOM-free.
 * Parity with the legacy methods is enforced by tests/core/geometry.parity.test.mjs. */
import { clamp, layout, index } from './index.js';

/** @typedef {{ measure:(text:string, font:string)=>number, fontSize?:number, align?:string, boxFit?:'compact'|'normal'|'spacious', fontFamily?:string }} SizeOptions */

export const titleFont = (fs, family) => `600 ${fs || 13}px ${family || 'system-ui, sans-serif'}`;

/** Legacy Canvas.nodeSize — the rendered box of a block, before viewport zoom.
 * @param {SizeOptions} o
 * @returns {{w:number,h:number,hasMeta:boolean,custom:boolean,scale:number}} */
export function nodeSize(n, isModule, kidCount, o) {
  const textW = o.measure;
  const hasMeta = !!(n.type || n.status || (n.tags && n.tags.length) || isModule);
  const fs = Number(o.fontSize) || 13;
  const align = o.align || 'auto';
  const boxFit = o.boxFit || 'normal';
  const effAlign = n.align || align; void effAlign;
  const scale = (typeof n.scale === 'number' && n.scale > 0) ? clamp(n.scale, 0.4, 3.0) : 1.0;

  const effFs = fs * scale;
  const fontScale = effFs / 13;
  const pill = ['stadium', 'circle', 'dcircle'].includes(n.shape);
  const padScale = (boxFit === 'spacious' ? 1.3 : boxFit === 'compact' ? 0.75 : 1.0) * scale;
  const padX = Math.round(((pill ? 18 : 14) * 0.3 + (pill ? 18 : 14) * fontScale * 0.7) * padScale);
  const padY = Math.round((10 * 0.3 + 10 * fontScale * 0.7) * padScale);
  const glyphW = Math.round(Math.max(14 * scale, effFs * 1.15));
  const extra = (isModule ? Math.round(28 * fontScale) : 0) + glyphW + Math.round(7 * scale);

  const font = titleFont(effFs, o.fontFamily);
  const paras = String(n.label || ' ').split('\n');
  const widest = Math.max(...paras.map((p) => textW(p, font)));

  const minW = Math.round((pill ? 150 : 130) * Math.max(0.75, Math.pow(fontScale, 0.92)) * padScale);
  const maxW = Math.round(Math.max(300 * fontScale * padScale, minW + 120 * fontScale));

  const words = String(n.label || '').split(/\s+/);
  const longestWordW = Math.max(0, ...words.map((w) => textW(w, font)));
  const neededW = Math.max(widest + padX * 2 + extra + 6 * scale, longestWordW + padX * 2 + extra + 6 * scale);
  const autoW = Math.round(clamp(neededW, minW, Math.max(maxW, longestWordW + padX * 2 + extra + 10 * scale)));
  const w = (n.w && n.w > 0) ? Math.max(Math.round(40 * scale), Math.round(n.w * scale)) : autoW;

  const inner = Math.max(30 * scale, w - padX * 2 - extra);
  const titleLh = Math.round(effFs * 1.385);
  const metaLh = Math.round(Math.max(10 * scale, effFs * 0.85) * 1.36);
  const gap = Math.round(clamp(effFs * 0.25, 3 * scale, 10 * scale));

  let lines = 0;
  for (const p of paras) lines += Math.max(1, Math.ceil(textW(p, font) / inner));
  lines = Math.min(10, lines);

  const hh = Math.round(padY * 2 + lines * titleLh + (hasMeta ? metaLh + gap + 2 * scale : 0));
  const minH = Math.round(44 * Math.max(0.8, fontScale * 0.85) * padScale);
  const h = (n.h && n.h > 0) ? Math.max(Math.round(24 * scale), Math.round(n.h * scale)) : Math.max(minH, hh);
  return { w, h, hasMeta, custom: !!(n.w || n.h), scale };
}

/** A memoizing nodeSize bound to one set of typography options (legacy Canvas.sizeCache). */
export function createSizer(o) {
  const cache = new Map();
  const sizer = (n, isModule, kidCount) => {
    const key = `${n.id || '-'}|${n.w || '-'}|${n.h || '-'}|${n.label}|${n.shape}|${isModule ? kidCount : '-'}|${!!(n.type || n.status || (n.tags && n.tags.length) || isModule) ? 1 : 0}|${n.align || ''}|${n.valign || ''}|${n.scale || 1}`;
    const hit = cache.get(key); if (hit) return hit;
    const res = nodeSize(n, isModule, kidCount, o);
    if (cache.size > 4000) cache.clear();
    cache.set(key, res);
    return res;
  };
  sizer.clear = () => cache.clear();
  return sizer;
}

/** Size of block `n` in graph `g`, accounting for module blocks and their child count. */
export function sizeInGraph(g, n, sizer) {
  const idx = index(g);
  const mod = idx.moduleByNode.get(n.id);
  return sizer(n, !!mod, mod ? (idx.children.get(mod.id) || []).length : 0);
}

/** Legacy Canvas.ensurePositions — gives every block with a non-finite x/y a sensible spot,
 * per module context: a fresh layout when most blocks are unplaced, otherwise next to a
 * connected neighbour (or below everything), nudged until it no longer overlaps.
 * Mutates `g`; returns whether anything moved. */
export function ensurePositions(g, sizer) {
  const idx = index(g);
  const ctxs = [null, ...g.modules.map((m) => m.id)];
  const horiz = g.board.direction === 'LR' || g.board.direction === 'RL';
  const sign = g.board.direction === 'RL' || g.board.direction === 'BT' ? -1 : 1;
  let changed = false;
  for (const ctx of ctxs) {
    const members = g.nodes.filter((n) => (n.parent || null) === ctx);
    const bad = members.filter((n) => !Number.isFinite(n.x) || !Number.isFinite(n.y));
    if (!bad.length) continue;
    changed = true;
    const ids = new Set(members.map((n) => n.id));
    const sizeOf = (n) => { const mod = idx.moduleByNode.get(n.id); return sizer(n, !!mod, mod ? g.nodes.filter((k) => k.parent === mod.id).length : 0); };
    if (bad.length === members.length || bad.length > members.length * 0.6) {
      const edges = g.edges.filter((e) => ids.has(e.source) && ids.has(e.target));
      const lay = layout(members.map((n) => ({ id: n.id, ...sizeOf(n) })), edges, g.board.direction);
      const pts = [...lay.values()];
      const cx = pts.reduce((s, p) => s + p.x, 0) / (pts.length || 1), cy = pts.reduce((s, p) => s + p.y, 0) / (pts.length || 1);
      for (const n of members) { const p = lay.get(n.id); n.x = Math.round(p.x - (ctx ? cx : 0)); n.y = Math.round(p.y - (ctx ? cy : 0)); }
      continue;
    }
    const placed = members.filter((n) => Number.isFinite(n.x));
    const overlaps = (x, y, s, self) => placed.some((o) => { if (o === self) return false; const os = sizeOf(o); return Math.abs(o.x - x) < (os.w + s.w) / 2 + 24 && Math.abs(o.y - y) < (os.h + s.h) / 2 + 20; });
    for (const n of bad) {
      const s = sizeOf(n);
      const nbr = g.edges.map((e) => (e.target === n.id ? e.source : e.source === n.id ? e.target : null)).map((id) => placed.find((p) => p.id === id)).find(Boolean);
      let x, y;
      if (nbr) {
        const incoming = g.edges.some((e) => e.target === n.id && e.source === nbr.id);
        const d = incoming ? 1 : -1;
        const ns = sizeOf(nbr);
        x = horiz ? nbr.x + sign * d * ((ns.w + s.w) / 2 + 90) : nbr.x;
        y = horiz ? nbr.y : nbr.y + sign * d * ((ns.h + s.h) / 2 + 70);
      } else {
        const maxY = Math.max(...placed.map((p) => p.y + sizeOf(p).h / 2));
        const minX = Math.min(...placed.map((p) => p.x - sizeOf(p).w / 2));
        x = minX + s.w / 2; y = maxY + 80 + s.h / 2;
      }
      let guard = 0;
      while (overlaps(x, y, s, n) && guard++ < 40) { if (horiz) y += s.h + 24; else x += s.w + 24; }
      n.x = Math.round(x); n.y = Math.round(y); placed.push(n);
    }
  }
  return changed;
}

/** Deterministic approximate text width for tests, workers and SSR (no canvas available). */
export function approxMeasure(text, font) {
  const px = Number((/(\d+(?:\.\d+)?)px/.exec(font) || [])[1]) || 13;
  return String(text).length * px * 0.56;
}

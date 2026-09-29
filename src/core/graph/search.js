/* FlowBlocks core — Fuzzy search.
 * Ported verbatim from public/legacy/flowblocks.html (lines 3758–3788); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from './namespace.js';

/* ---------- fuzzy search ---------- */
FB.fuzzy = (query, text) => {
  const q = query.toLowerCase().trim(), t = String(text || '').toLowerCase();
  if (!q) return 1;
  const at = t.indexOf(q);
  if (at >= 0) return 100 - at + (at === 0 ? 50 : 0) - t.length * 0.1;
  let ti = 0, score = 0, streak = 0;
  for (const c of q) {
    const f = t.indexOf(c, ti);
    if (f < 0) return 0;
    streak = f === ti ? streak + 1 : 0;
    score += 1 + streak * 2 + (f === 0 || /[\s_\-/]/.test(t[f - 1]) ? 4 : 0);
    ti = f + 1;
  }
  return score - t.length * 0.05;
};

/** Fuzzy-search every node in the project (ignores module/context scoping by design —
 * reused by Palette and by Inspector's cross-module "Link elsewhere" search). */
FB.searchNodes = (g, q, limit) => {
  if (!q || !g) return [];
  const idx = FB.index(g);
  const res = [];
  for (const n of g.nodes) {
    const isMod = idx.moduleByNode.has(n.id);
    const s = Math.max(FB.fuzzy(q, n.label), FB.fuzzy(q, n.description) * 0.5, FB.fuzzy(q, (n.tags || []).join(' ')) * 0.8, FB.fuzzy(q, n.type) * 0.5);
    if (s > 0) res.push({ s, node: n, isMod, sub: n.parent ? FB.modulePath(g, n.parent).map((m) => m.name).join(' / ') : (n.tags || []).join(', ') });
  }
  res.sort((a, b) => b.s - a.s);
  return typeof limit === 'number' ? res.slice(0, limit) : res;
};

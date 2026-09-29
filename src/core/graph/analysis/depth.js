/* FlowBlocks core — Depth engine — view-state depth levels for the 3D view.
 * Ported verbatim from public/legacy/flowblocks.html (lines 1802–1968); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from '../namespace.js';

/* ============================================================================
 * DEPTH ENGINE — pure, DOM-free. (input, mode, opts) → depth level per block.
 * Z is view state only: nothing here is written to GraphIR or Mermaid.
 * input: { nodes:[{id,label,type,tags,group,status}], edges:[{source,target}], diff: Map<id,'added'|'removed'|'modified'> }
 * returns { level: Map<id,number>, fade: Map<id,number>, layers:[{name,level,ids}], key, info, focusId }
 * ==========================================================================*/
/* DEPTH-ENGINE:BEGIN */
FB.depth = (() => {
  const MODES = ['flat', 'layers', 'impact', 'diff'];
  const MAX_LAYERS = 8;
  const IMPACT_HOPS = 3;

  /** Longest-path rank from sources. Cycles never hang: members keep the best rank reached. */
  function flowRank(ids, edges) {
    const indeg = new Map(ids.map((id) => [id, 0]));
    const out = new Map(ids.map((id) => [id, []]));
    for (const e of edges) {
      if (!indeg.has(e.source) || !indeg.has(e.target) || e.source === e.target) continue;
      out.get(e.source).push(e.target); indeg.set(e.target, indeg.get(e.target) + 1);
    }
    const rank = new Map(); const queue = [];
    for (const id of ids) if (indeg.get(id) === 0) { rank.set(id, 0); queue.push(id); }
    if (!queue.length && ids.length) { rank.set(ids[0], 0); queue.push(ids[0]); indeg.set(ids[0], 0); }
    const left = new Map(indeg);
    for (let head = 0; head < queue.length; head++) {
      const c = queue[head];
      for (const t of out.get(c)) {
        rank.set(t, Math.max(rank.has(t) ? rank.get(t) : 0, rank.get(c) + 1));
        left.set(t, left.get(t) - 1);
        if (left.get(t) === 0) queue.push(t);
      }
      if (head === queue.length - 1 && queue.length < ids.length) {
        // cycle: release the unprocessed node with the highest rank so far
        let pick = null;
        for (const id of ids) if (left.get(id) > 0 && rank.has(id) && (pick === null || rank.get(id) > rank.get(pick))) pick = id;
        if (pick === null) pick = ids.find((id) => left.get(id) > 0 && !queue.includes(id)) || null;
        if (pick !== null) { if (!rank.has(pick)) rank.set(pick, 0); left.set(pick, 0); queue.push(pick); }
      }
    }
    for (const id of ids) if (!rank.has(id)) rank.set(id, 0);
    return rank;
  }

  const norm = (s) => String(s || '').trim();
  const keyOf = (n, key) => key === 'type' ? norm(n.type) : key === 'group' ? norm(n.group) : key === 'tag' ? norm((n.tags || [])[0]) : '';

  /** Choose the most meaningful layering: explicit types, then groups, then first tags, then data flow. */
  function pickLayerKey(nodes) {
    const n = nodes.length || 1;
    for (const key of ['type', 'group', 'tag']) {
      const vals = nodes.map((x) => keyOf(x, key).toLowerCase()).filter(Boolean);
      const min = key === 'type' ? 0.5 : key === 'group' ? 0.4 : 0.5;
      if (new Set(vals).size >= 2 && vals.length >= n * min) return key;
    }
    return 'flow';
  }

  function layersFor(nodes, edges) {
    const ids = nodes.map((x) => x.id);
    const rank = flowRank(ids, edges);
    const key = pickLayerKey(nodes);
    let buckets = new Map(); // name → ids
    if (key === 'flow') {
      const max = Math.max(0, ...ids.map((id) => rank.get(id)));
      const bins = Math.min(MAX_LAYERS, max + 1, Math.max(2, Math.ceil(Math.sqrt(ids.length))));
      for (const id of ids) {
        const b = max === 0 ? 0 : Math.round((rank.get(id) / max) * (bins - 1));
        const name = `Stage ${b + 1}`;
        if (!buckets.has(name)) buckets.set(name, []);
        buckets.get(name).push(id);
      }
    } else {
      const display = new Map();
      for (const x of nodes) {
        const raw = keyOf(x, key); const k = raw.toLowerCase() || '\u0000other';
        if (!display.has(k)) display.set(k, raw || 'Other');
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(x.id);
      }
      let entries = [...buckets.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
      if (entries.length > MAX_LAYERS) {
        const keep = entries.slice(0, MAX_LAYERS - 1).filter((e) => e[0] !== '\u0000other');
        const rest = entries.filter((e) => !keep.includes(e)).flatMap((e) => e[1]);
        entries = [...keep, ['\u0000other', rest]];
      }
      buckets = new Map(entries.map(([k, v]) => [display.get(k) || 'Other', v]));
    }
    const meanRank = (list) => list.reduce((s, id) => s + rank.get(id), 0) / (list.length || 1);
    const ordered = [...buckets.entries()]
      .map(([name, list]) => ({ name, ids: list, r: meanRank(list) }))
      .sort((a, b) => (key === 'flow' ? 0 : a.r - b.r) || (key === 'flow' ? Number(a.name.slice(6)) - Number(b.name.slice(6)) : a.name.localeCompare(b.name)));
    return { key, layers: ordered.map((l, i) => ({ name: l.name, level: i, ids: l.ids })) };
  }

  function bfs(start, adj) {
    const dist = new Map([[start, 0]]); const q = [start];
    for (let h = 0; h < q.length; h++) for (const nb of adj.get(q[h]) || []) if (!dist.has(nb)) { dist.set(nb, dist.get(q[h]) + 1); q.push(nb); }
    return dist;
  }

  function compute(input, mode, opts) {
    const nodes = (input && input.nodes) || []; const edges = (input && input.edges) || [];
    const o = opts || {};
    const level = new Map(); const fade = new Map();
    const res = { level, fade, layers: [], key: '', info: '', focusId: null, mode: MODES.includes(mode) ? mode : 'flat' };
    const setAll = (lv, fd) => { for (const x of nodes) { level.set(x.id, lv); fade.set(x.id, fd); } };
    if (!nodes.length) { res.info = 'Nothing to show yet. Add blocks in 2D or paste Mermaid.'; return res; }

    if (res.mode === 'layers') {
      const L = layersFor(nodes, edges);
      res.key = L.key; res.layers = L.layers;
      for (const l of L.layers) for (const id of l.ids) { level.set(id, l.level); fade.set(id, 1); }
      const by = { type: 'block type', group: 'group', tag: 'first tag', flow: 'data-flow stage' }[L.key];
      res.info = `Layered by ${by}: ${L.layers.length} floor${L.layers.length === 1 ? '' : 's'}. Edges that jump floors show coupling.`;
      return res;
    }

    if (res.mode === 'impact') {
      const ids = new Set(nodes.map((x) => x.id));
      const focus = o.focusId && ids.has(o.focusId) ? o.focusId : null;
      if (!focus) { setAll(0, 1); res.info = 'Select a block to raise its blast radius.'; return res; }
      res.focusId = focus;
      const down = new Map(nodes.map((x) => [x.id, []])); const up = new Map(nodes.map((x) => [x.id, []]));
      for (const e of edges) if (ids.has(e.source) && ids.has(e.target)) { down.get(e.source).push(e.target); up.get(e.target).push(e.source); }
      const dDown = bfs(focus, down); const dUp = bfs(focus, up);
      let within = 0, upstream = 0;
      for (const x of nodes) {
        if (x.id === focus) { level.set(x.id, IMPACT_HOPS + 1); fade.set(x.id, 1); continue; }
        if (dDown.has(x.id)) {
          const d = dDown.get(x.id);
          if (d <= IMPACT_HOPS) { within++; level.set(x.id, IMPACT_HOPS + 1 - d); fade.set(x.id, 1); }
          else { level.set(x.id, 0.5); fade.set(x.id, 0.7); }
        } else if (dUp.has(x.id)) { upstream++; level.set(x.id, 0); fade.set(x.id, 0.6); }
        else { level.set(x.id, 0); fade.set(x.id, 0.22); }
      }
      const label = (nodes.find((x) => x.id === focus) || {}).label || 'This block';
      res.info = within
        ? `If ${label} fails, ${within} block${within === 1 ? '' : 's'} downstream within ${IMPACT_HOPS} hops ${within === 1 ? 'is' : 'are'} hit. ${upstream} upstream.`
        : `${label} has no downstream blocks. ${upstream} upstream feed it.`;
      return res;
    }

    if (res.mode === 'diff') {
      const diff = input.diff instanceof Map ? input.diff : new Map();
      const count = { added: 0, modified: 0, removed: 0 };
      let any = false;
      for (const x of nodes) {
        const st = diff.get(x.id);
        if (st === 'added') { level.set(x.id, 2.2); fade.set(x.id, 1); count.added++; any = true; }
        else if (st === 'modified') { level.set(x.id, 1.1); fade.set(x.id, 1); count.modified++; any = true; }
        else if (st === 'removed') { level.set(x.id, -1.1); fade.set(x.id, 0.5); count.removed++; any = true; }
        else { level.set(x.id, 0); fade.set(x.id, any || diff.size ? 0.45 : 1); }
      }
      if (!any && !diff.size) { setAll(0, 1); res.info = 'No changes to show. Open Compare versions or an AI Plan to see them rise.'; return res; }
      for (const x of nodes) if (!diff.has(x.id)) fade.set(x.id, 0.45);
      res.info = `${count.added} added float up, ${count.modified} changed, ${count.removed} removed sink.`;
      return res;
    }

    setAll(0, 1);
    res.info = 'Flat: the 2D layout with no depth. Edit here or press D to go back to 2D.';
    return res;
  }

  return { MODES, compute, flowRank, pickLayerKey };
})();
/* DEPTH-ENGINE:END */

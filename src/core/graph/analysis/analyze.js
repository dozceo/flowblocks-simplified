/* FlowBlocks core — Local structural analysis findings.
 * Ported verbatim from public/legacy/flowblocks.html (lines 3725–3756); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from '../namespace.js';

/* ============================================================================
 * ANALYSIS — deterministic structural findings (suggestions, not verdicts)
 * ==========================================================================*/
FB.analyze = (g) => {
  const idx = FB.index(g);
  const mods = new Set(g.modules.map((m) => m.nodeId));
  const leaf = g.nodes.filter((n) => !mods.has(n.id));
  const deg = new Map(g.nodes.map((n) => [n.id, { in: 0, out: 0 }]));
  for (const e of g.edges) { if (deg.has(e.source)) deg.get(e.source).out++; if (deg.has(e.target)) deg.get(e.target).in++; }
  const findings = [];
  const orphans = leaf.filter((n) => { const d = deg.get(n.id); return d.in + d.out === 0; });
  if (orphans.length) findings.push({ kind: 'orphan', severity: 'medium', title: `${orphans.length} unconnected block${orphans.length > 1 ? 's' : ''}`, detail: 'These blocks have no connections. They may be unfinished or no longer used.', ids: orphans.map((n) => n.id) });
  const sinks = leaf.filter((n) => { const d = deg.get(n.id); return d.in > 0 && d.out === 0; });
  if (sinks.length && g.edges.length > 2) findings.push({ kind: 'deadend', severity: 'low', title: `${sinks.length} end point${sinks.length > 1 ? 's' : ''}`, detail: 'Flow stops here. Check that each is an intended outcome, not a missing step.', ids: sinks.map((n) => n.id) });
  // cycles via Tarjan
  let index = 0; const st = [], on = new Set(), ix = new Map(), low = new Map(), sccs = [];
  const adj = new Map(g.nodes.map((n) => [n.id, []])); for (const e of g.edges) if (adj.has(e.source) && adj.has(e.target)) adj.get(e.source).push(e.target);
  const strong = (v) => { ix.set(v, index); low.set(v, index); index++; st.push(v); on.add(v); for (const w of adj.get(v)) { if (!ix.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); } else if (on.has(w)) low.set(v, Math.min(low.get(v), ix.get(w))); } if (low.get(v) === ix.get(v)) { const c = []; let w; do { w = st.pop(); on.delete(w); c.push(w); } while (w !== v); if (c.length > 1) sccs.push(c); } };
  if (g.nodes.length < 2000) for (const n of g.nodes) if (!ix.has(n.id)) strong(n.id);
  for (const c of sccs) findings.push({ kind: 'cycle', severity: 'medium', title: `Loop through ${c.length} blocks`, detail: `${c.map((id) => idx.nodes.get(id).label).slice(0, 5).join(' → ')}. Loops can be intentional (retries, feedback) — confirm there is an exit.`, ids: c });
  const n = leaf.length;
  if (n >= 5) {
    const hubs = leaf.filter((x) => { const d = deg.get(x.id); return d.in + d.out >= Math.max(4, Math.ceil(n * 0.35)); });
    if (hubs.length) findings.push({ kind: 'hub', severity: 'high', title: `${hubs.length} highly connected block${hubs.length > 1 ? 's' : ''}`, detail: `${hubs.map((h) => h.label).join(', ')} touch a large share of the system — likely single points of failure or candidates to split.`, ids: hubs.map((h) => h.id) });
  }
  const unl = g.edges.filter((e) => !e.label);
  if (g.edges.length >= 4 && unl.length / g.edges.length > 0.6) findings.push({ kind: 'labels', severity: 'low', title: `${unl.length} of ${g.edges.length} connections unlabeled`, detail: 'Naming what flows along a connection makes the system easier to reason about.', ids: [] });
  const byLabel = new Map(); for (const x of leaf) { const k = x.label.trim().toLowerCase(); byLabel.set(k, [...(byLabel.get(k) || []), x.id]); }
  for (const [k, ids] of byLabel) if (ids.length > 1) findings.push({ kind: 'duplicate', severity: 'low', title: `“${idx.nodes.get(ids[0]).label}” appears ${ids.length} times`, detail: 'Duplicate concepts can hide split responsibilities.', ids });
  for (const m of g.modules) { const io = FB.moduleIO(g, m.id, idx); if (!io.inputs.length && !io.outputs.length && !g.edges.some((e) => e.source === m.nodeId || e.target === m.nodeId)) findings.push({ kind: 'isolated', severity: 'medium', title: `Module “${m.name}” is isolated`, detail: 'Nothing flows in or out of this module.', ids: [m.nodeId] }); }
  return findings;
};

/* GraphIR contract checks. Read-only: reports problems, never repairs or drops data.
 * The contract itself is documented in docs/react-rebuild/GRAPHIR-CONTRACT.md. */

/** @typedef {{ level: 'error'|'warn', path: string, msg: string }} GraphIssue */

const COLLECTIONS = ['nodes', 'edges', 'groups', 'modules', 'notes'];
const NOTE_KINDS = ['note', 'decision', 'assumption', 'risk'];
const NOTE_TARGETS = ['node', 'edge', 'module', 'version', 'project', 'group'];

/** @returns {GraphIssue[]} */
export function validateGraph(g) {
  const issues = [];
  const err = (path, msg) => issues.push({ level: 'error', path, msg });
  const warn = (path, msg) => issues.push({ level: 'warn', path, msg });
  if (!g || typeof g !== 'object') { err('', 'GraphIR must be an object'); return issues; }
  for (const k of COLLECTIONS) if (!Array.isArray(g[k])) err(k, `${k} must be an array`);
  if (issues.length) return issues;

  const nodeIds = new Set();
  g.nodes.forEach((n, i) => {
    if (!n || typeof n.id !== 'string' || !n.id) { err(`nodes[${i}]`, 'node has no id'); return; }
    if (nodeIds.has(n.id)) err(`nodes[${i}]`, `duplicate node id ${n.id}`);
    nodeIds.add(n.id);
  });
  const moduleIds = new Set(g.modules.map((m) => m && m.id));
  g.modules.forEach((m, i) => { if (!nodeIds.has(m && m.nodeId)) err(`modules[${i}]`, `module ${m && m.id} points at missing node ${m && m.nodeId}`); });
  g.nodes.forEach((n, i) => {
    // node.parent is a MODULE id, never a node id.
    if (n.parent && !moduleIds.has(n.parent)) warn(`nodes[${i}].parent`, nodeIds.has(n.parent) ? `parent ${n.parent} is a node id; parent must be a module id` : `parent ${n.parent} is not a module`);
  });
  g.edges.forEach((e, i) => {
    if (!e || !e.id) err(`edges[${i}]`, 'edge has no id');
    else if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) warn(`edges[${i}]`, `edge ${e.id} is dangling (kept; serialize skips it)`);
  });
  g.groups.forEach((gr, i) => {
    for (const id of (gr && gr.nodeIds) || []) if (!nodeIds.has(id)) warn(`groups[${i}].nodeIds`, `group ${gr.id} lists missing node ${id}`);
    if (gr && gr.parent && !moduleIds.has(gr.parent)) warn(`groups[${i}].parent`, `group ${gr.id} parent ${gr.parent} is not a module`);
  });
  g.notes.forEach((nt, i) => {
    if (!nt || !NOTE_KINDS.includes(nt.kind)) warn(`notes[${i}].kind`, `unknown note kind ${nt && nt.kind}`);
    if (nt && !NOTE_TARGETS.includes(nt.targetType)) warn(`notes[${i}].targetType`, `unknown note target ${nt.targetType}`);
  });
  if (hasModuleCycle(g)) err('modules', 'module nesting contains a cycle');
  return issues;
}

function hasModuleCycle(g) {
  const nodeParent = new Map(g.nodes.map((n) => [n.id, n.parent || null]));
  for (const m of g.modules) {
    const seen = new Set([m.id]);
    let cur = nodeParent.get(m.nodeId);
    while (cur) {
      if (seen.has(cur)) return true;
      seen.add(cur);
      const pm = g.modules.find((x) => x.id === cur);
      cur = pm ? nodeParent.get(pm.nodeId) : null;
    }
  }
  return false;
}

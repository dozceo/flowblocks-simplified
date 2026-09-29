/* FlowBlocks core — GraphIR → Mermaid serializer.
 * Ported verbatim from public/legacy/flowblocks.html (lines 2262–2365); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from '../namespace.js';

/* ============================================================================
 * SERIALIZER — GraphIR → Mermaid (modules & groups become subgraphs)
 * Returns { text, lineMap:{lines:{line:[ids]}, nodes:{id:line}, edges:{id:line}} }
 * ==========================================================================*/
function encodeLabel(label) {
  const t = String(label == null ? '' : label).replace(/"/g, '#quot;').replace(/\n/g, '<br/>');
  return `"${t}"`;
}
/** Given a line index whose trimmed text starts with `subgraph`, returns the line index of its
 * matching `end` (tracking nested subgraph/end pairs). Pure text scan — no GraphIR involved.
 * Shared by the Mermaid panel's per-module scope clipping and its fold/collapse gutter. */
FB.matchSubgraphEnd = (lines, startLine) => {
  let depth = 0;
  for (let i = startLine; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^subgraph\b/.test(t)) depth++;
    else if (/^end\b/.test(t)) { depth--; if (depth === 0) return i; }
  }
  return lines.length - 1;
};

FB.serialize = (g) => {
  const gg = FB.clone(g);
  FB.ensureMermaidIds(gg);
  // mirror ids back onto original so exports stay stable across sessions
  g.nodes.forEach((n, i) => { n.mermaidId = gg.nodes[i].mermaidId; });
  g.groups.forEach((x, i) => { x.mermaidId = gg.groups[i].mermaidId; });
  const idx = FB.index(gg);
  const out = [];
  const lineMap = { lines: {}, nodes: {}, edges: {} };
  const push = (s, id) => { if (id) { lineMap.lines[out.length] = [id]; } out.push(s); };
  if (gg.board.arrowStyle === 'straight') {
    push("%%{ init: { 'flowchart': { 'curve': 'linear' } } }%%");
  }
  push(`flowchart ${gg.board.direction || 'LR'}`);

  const nodeDecl = (n) => {
    const [o, c] = FB.SHAPE_SYNTAX[n.shape] || FB.SHAPE_SYNTAX.rect;
    const cls = n.classes && n.classes.length ? ':::' + n.classes[0] : '';
    if (n.label === n.mermaidId && n.shape === 'rect') return `${n.mermaidId}${cls}`;
    const safe = /^[A-Za-z0-9\u00C0-\uFFFF _.,'?!:\-\/]+$/.test(n.label) && !/^\s|\s$/.test(n.label);
    return `${n.mermaidId}${o}${safe ? n.label : encodeLabel(n.label)}${c}${cls}`;
  };
  const groupOf = new Map();
  for (const gr of gg.groups) for (const nid of gr.nodeIds) groupOf.set(nid, gr.id);
  const childGroups = (pid, ctx) => gg.groups.filter((x) => x.parentGroupId === pid && (x.parent || null) === ctx);

  const emitContext = (ctx, indent) => {
    const pad = '    '.repeat(indent);
    const emitGroup = (gr, depth) => {
      const p = '    '.repeat(depth);
      push(`${p}subgraph ${gr.mermaidId}[${encodeLabel(gr.name)}]`, gr.id);
      for (const nid of gr.nodeIds) { const n = idx.nodes.get(nid); if (n && (n.parent || null) === ctx) emitNode(n, depth + 1); }
      for (const cg of childGroups(gr.id, ctx)) emitGroup(cg, depth + 1);
      push(`${p}end`);
    };
    const emitNode = (n, depth) => {
      const p = '    '.repeat(depth);
      const mod = idx.moduleByNode.get(n.id);
      if (mod) {
        push(`${p}subgraph ${n.mermaidId}[${encodeLabel(n.label)}]`, n.id);
        lineMap.nodes[n.id] = out.length - 1;
        const kids = gg.nodes.filter((k) => k.parent === mod.id);
        if (!kids.length) push(`${p}    %% empty module`);
        emitContext(mod.id, depth + 1);
        push(`${p}end`);
      } else {
        lineMap.nodes[n.id] = out.length;
        push(`${p}${nodeDecl(n)}`, n.id);
      }
    };
    for (const n of gg.nodes) if ((n.parent || null) === ctx && !groupOf.has(n.id)) emitNode(n, indent);
    for (const gr of childGroups(null, ctx)) emitGroup(gr, indent);
    void pad;
  };
  emitContext(null, 1);

  for (const e of gg.edges) {
    const a = idx.nodes.get(e.source), b = idx.nodes.get(e.target);
    if (!a || !b) continue;
    let op;
    const tail = e.head === 'arrow' ? '>' : e.head === 'circle' ? 'o' : e.head === 'cross' ? 'x' : '';
    if (e.stroke === 'invisible') op = '~~~';
    else if (e.stroke === 'dotted') op = tail ? `-.-${tail === '>' ? '>' : tail}` : '-.-';
    else if (e.stroke === 'thick') op = tail === '>' ? '==>' : '===';
    else op = tail ? `--${tail}` : '---';
    if (e.stroke === 'dotted' && tail && tail !== '>') op = '-.->';
    const pre = e.bidir && e.head === 'arrow' ? '<' : '';
    const lbl = e.label && e.stroke !== 'invisible' ? `|${String(e.label).replace(/\|/g, '/').replace(/\n/g, ' ').replace(/"/g, "'")}|` : '';
    lineMap.edges[e.id] = out.length;
    push(`    ${a.mermaidId} ${pre}${op}${lbl} ${b.mermaidId}`, e.id);
  }
  const defs = gg.metadata && gg.metadata.classDefs ? gg.metadata.classDefs : {};
  for (const [k, v] of Object.entries(defs)) push(`    classDef ${k} ${v}`);
  for (const n of gg.nodes) {
    if (n.classes && n.classes.length > 1) push(`    class ${n.mermaidId} ${n.classes.slice(1).join(',')}`);
    if (n.style && !idx.moduleByNode.get(n.id)) push(`    style ${n.mermaidId} ${n.style}`);
  }
  if (gg.metadata && gg.metadata.unsupported && gg.metadata.unsupported.length) {
    push('    %% Preserved lines FlowBlocks could not model:');
    for (const u of gg.metadata.unsupported) push(`    %% ${u}`);
  }
  return { text: out.join('\n'), lineMap };
};

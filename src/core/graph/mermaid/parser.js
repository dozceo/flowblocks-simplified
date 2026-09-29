/* FlowBlocks core — Mermaid flowchart → GraphIR parser.
 * Ported verbatim from public/legacy/flowblocks.html (lines 1985–2260); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from '../namespace.js';

/* ============================================================================
 * PARSER — Mermaid flowchart → GraphIR
 * Returns { graph, errors:[{line,msg}], partial:[{line,text}], lineMap }
 * Architected per diagram type: FB.parsers[type]
 * ==========================================================================*/
const SHAPES = [
  // [open, close, shape] — longest openers first
  ['(((', ')))', 'dcircle'], ['([', '])', 'stadium'], ['[[', ']]', 'subroutine'], ['[(', ')]', 'cylinder'],
  ['((', '))', 'circle'], ['{{', '}}', 'hexagon'], ['[/', '/]', 'parallelogram'], ['[\\', '\\]', 'parallelogram_alt'],
  ['[/', '\\]', 'trapezoid'], ['[\\', '/]', 'trapezoid_alt'], ['[', ']', 'rect'], ['(', ')', 'round'],
  ['{', '}', 'diamond'], ['>', ']', 'asymmetric']
];
FB.SHAPE_SYNTAX = {
  rect: ['[', ']'], round: ['(', ')'], stadium: ['([', '])'], subroutine: ['[[', ']]'], cylinder: ['[(', ')]'],
  circle: ['((', '))'], dcircle: ['(((', ')))'], diamond: ['{', '}'], hexagon: ['{{', '}}'],
  parallelogram: ['[/', '/]'], parallelogram_alt: ['[\\', '\\]'], trapezoid: ['[/', '\\]'], trapezoid_alt: ['[\\', '/]'],
  asymmetric: ['>', ']']
};
FB.SHAPE_NAMES = Object.keys(FB.SHAPE_SYNTAX);

const ID_RE = /[A-Za-z0-9_\u00C0-\uFFFF](?:[A-Za-z0-9_\u00C0-\uFFFF]|-(?![-.>=xo][-.>=]?))*/y;
const EDGE_TEXT_RE = /\s*(<)?(--|==|-\.)(?![-=.>])\s*([^|]*?)\s*(-{2,}[>ox]|-{3,}|={2,}>|={3,}|\.-+>|\.-+)/y;
const EDGE_RE = /\s*(<)?(-{2,}[>ox]|-{3,}|={2,}>|={3,}|-\.+->|-\.+-|~{3,})\s*(?:\|([^|]*)\|)?/y;

function decodeLabel(s) {
  let t = s.trim();
  if (t.length >= 2 && t[0] === '"' && t[t.length - 1] === '"') t = t.slice(1, -1);
  if (t.startsWith('`') && t.endsWith('`')) t = t.slice(1, -1);
  return t.replace(/<br\s*\/?>/gi, '\n').replace(/#quot;/g, '"').replace(/#amp;/g, '&').replace(/#lt;/g, '<').replace(/#gt;/g, '>');
}

function classifyEdge(op) {
  let stroke = 'solid', head = 'none';
  if (/~/.test(op)) stroke = 'invisible';
  else if (/\./.test(op)) stroke = 'dotted';
  else if (/=/.test(op)) stroke = 'thick';
  const last = op[op.length - 1];
  if (last === '>') head = 'arrow'; else if (last === 'o') head = 'circle'; else if (last === 'x') head = 'cross';
  return { stroke, head };
}

/** Parse one node reference at pos. Returns {id,label?,shape?,classes,end} or null. */
function parseNodeRef(s, pos) {
  let i = pos;
  while (i < s.length && s[i] === ' ') i++;
  ID_RE.lastIndex = i;
  const m = ID_RE.exec(s);
  if (!m) return null;
  const ref = { id: m[0], label: undefined, shape: undefined, classes: [], end: ID_RE.lastIndex };
  i = ref.end;
  // shape + label
  for (const [open, close, shape] of SHAPES) {
    if (s.startsWith(open, i)) {
      let j = i + open.length;
      let body;
      if (s[j] === '"') {
        const q = s.indexOf('"', j + 1);
        if (q < 0) return { error: `Unclosed quote in label of "${ref.id}"` };
        body = s.slice(j, q + 1);
        j = q + 1;
        if (!s.startsWith(close, j)) {
          // tolerate spaces before close
          const k = s.indexOf(close, j);
          if (k < 0) return { error: `Missing "${close}" after label of "${ref.id}"` };
          j = k;
        }
      } else {
        const k = s.indexOf(close, j);
        if (k < 0) {
          if (shape === 'asymmetric') continue; // ">" may be part of something else
          return { error: `Missing "${close}" to close the label of "${ref.id}"` };
        }
        body = s.slice(j, k);
        j = k;
      }
      // prevent "[" matching when a longer form like "[/" "\]" pairs mismatched
      ref.label = decodeLabel(body);
      ref.shape = shape;
      i = j + close.length;
      break;
    }
  }
  // :::class
  while (s.startsWith(':::', i)) {
    i += 3;
    ID_RE.lastIndex = i;
    const c = ID_RE.exec(s);
    if (!c) return { error: 'Expected class name after ":::"' };
    ref.classes.push(c[0]);
    i = ID_RE.lastIndex;
  }
  ref.end = i;
  return ref;
}

function parseGroupRefs(s, pos) {
  const refs = [];
  let r = parseNodeRef(s, pos);
  if (!r || r.error) return r;
  refs.push(r);
  let i = r.end;
  for (;;) {
    const amp = /\s*&\s*/y; amp.lastIndex = i;
    if (!amp.exec(s)) break;
    const r2 = parseNodeRef(s, amp.lastIndex);
    if (!r2 || r2.error) return r2 || { error: 'Expected a node after "&"' };
    refs.push(r2); i = r2.end;
  }
  return { refs, end: i };
}

function parseEdgeOp(s, pos) {
  EDGE_TEXT_RE.lastIndex = pos;
  let m = EDGE_TEXT_RE.exec(s);
  if (m && m[3]) {
    const opener = m[2];
    const closer = m[4];
    const combined = opener === '-.' ? '-.' + closer : (opener === '==' ? '==' + closer : '--' + closer);
    return { ...classifyEdge(combined), bidir: !!m[1], label: decodeLabel(m[3]), end: EDGE_TEXT_RE.lastIndex };
  }
  EDGE_RE.lastIndex = pos;
  m = EDGE_RE.exec(s);
  if (!m) return null;
  return { ...classifyEdge(m[2]), bidir: !!m[1], label: m[3] ? decodeLabel(m[3]) : '', end: EDGE_RE.lastIndex };
}

FB.splitStatements = (text) => {
  // returns [{line (0-based), text}]
  const out = [];
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((raw, ln) => {
    const noComment = raw.replace(/%%(?!\{).*$/, '');
    // split on ; not inside quotes/brackets
    let depth = 0, inQ = false, start = 0;
    for (let i = 0; i < noComment.length; i++) {
      const c = noComment[i];
      if (c === '"') inQ = !inQ;
      else if (!inQ && '[({'.includes(c)) depth++;
      else if (!inQ && '])}'.includes(c)) depth = Math.max(0, depth - 1);
      else if (!inQ && depth === 0 && c === ';') {
        const t = noComment.slice(start, i).trim(); if (t) out.push({ line: ln, text: t }); start = i + 1;
      }
    }
    const t = noComment.slice(start).trim();
    if (t) out.push({ line: ln, text: t });
  });
  return out;
};

FB.parsers = {};
FB.parsers.flowchart = function parseFlowchart(stmts, headerMatch, opts) {
  const g = FB.emptyGraph();
  g.board.direction = (headerMatch[2] || 'TB').toUpperCase().replace('TD', 'TB');
  g.board.arrowStyle = (opts && opts.defaultArrowStyle) || 'curved';
  for (const { text } of stmts) {
    if (/['"]?curve['"]?\s*:\s*['"]?linear['"]?/i.test(text)) g.board.arrowStyle = 'straight';
    else if (/['"]?curve['"]?\s*:\s*['"]?basis['"]?/i.test(text)) g.board.arrowStyle = 'curved';
  }
  const errors = [], partial = [];
  const lineMap = { nodes: {}, edges: {}, lines: {} }; // id→line, line→[ids]
  const byMid = new Map();
  const groupStack = [];
  const mark = (line, id) => { (lineMap.lines[line] = lineMap.lines[line] || []).push(id); };

  const touchNode = (ref, line) => {
    let n = byMid.get(ref.id);
    if (!n) {
      n = FB.makeNode(ref.label !== undefined ? ref.label : ref.id, { mermaidId: ref.id, x: NaN, y: NaN });
      byMid.set(ref.id, n);
      g.nodes.push(n);
      lineMap.nodes[n.id] = line;
      const grp = groupStack[groupStack.length - 1];
      if (grp) grp.nodeIds.push(n.id);
    } else if (ref.label !== undefined) {
      n.label = ref.label;
      lineMap.nodes[n.id] = line;
    }
    if (ref.shape) n.shape = ref.shape;
    for (const c of ref.classes) if (!n.classes.includes(c)) n.classes.push(c);
    mark(line, n.id);
    return n;
  };

  for (const { line, text } of stmts) {
    let m;
    if ((m = /^subgraph\s+(.+)$/i.exec(text))) {
      let rest = m[1].trim(), mid, name;
      const mm = /^([A-Za-z0-9_\u00C0-\uFFFF-]+)\s*\[\s*(.+?)\s*\]\s*$/.exec(rest);
      if (mm) { mid = mm[1]; name = decodeLabel(mm[2]); }
      else if (/^"/.test(rest)) { name = decodeLabel(rest); mid = FB.sanitizeId(name); }
      else if (/\s/.test(rest)) { name = rest; mid = FB.sanitizeId(rest); }
      else { mid = rest; name = rest; }
      const parent = groupStack[groupStack.length - 1];
      const grp = { id: FB.uid('g'), name, mermaidId: mid, nodeIds: [], parentGroupId: parent ? parent.id : null, parent: null };
      g.groups.push(grp); groupStack.push(grp); mark(line, grp.id);
      continue;
    }
    if (/^end$/i.test(text)) {
      if (!groupStack.length) errors.push({ line, msg: '"end" without a matching "subgraph"' });
      else groupStack.pop();
      continue;
    }
    if (/^direction\s+(LR|RL|TB|TD|BT)$/i.test(text)) continue; // subgraph direction: accepted, global layout owns direction
    if ((m = /^classDef\s+([\w,-]+)\s+(.+)$/.exec(text))) {
      for (const c of m[1].split(',')) g.metadata.classDefs[c.trim()] = m[2].trim().replace(/;$/, '');
      continue;
    }
    if ((m = /^class\s+([^\s]+)\s+([\w-]+)$/.exec(text))) {
      for (const idRaw of m[1].split(',')) {
        const n = byMid.get(idRaw.trim()) || touchNode({ id: idRaw.trim(), classes: [] }, line);
        if (!n.classes.includes(m[2])) n.classes.push(m[2]);
      }
      continue;
    }
    if ((m = /^style\s+([^\s]+)\s+(.+)$/.exec(text))) {
      const n = byMid.get(m[1]);
      if (n) n.style = m[2].trim(); else partial.push({ line, text });
      continue;
    }
    if (/^(click|linkStyle|accTitle|accDescr|title)\b/.test(text) || /@\{/.test(text) || /^%%\{/.test(text)) {
      partial.push({ line, text }); if (!/^%%\{/.test(text)) g.metadata.unsupported.push(text);
      continue;
    }
    // statement: group (edge group)*
    const first = parseGroupRefs(text, 0);
    if (!first || first.error) { errors.push({ line, msg: first ? first.error : `Could not read "${text.slice(0, 40)}"` }); continue; }
    let left = first.refs.map((r) => touchNode(r, line));
    let i = first.end;
    let bad = null;
    for (;;) {
      const op = parseEdgeOp(text, i);
      if (!op) break;
      const next = parseGroupRefs(text, op.end);
      if (!next || next.error) { bad = next ? next.error : 'Expected a node after the connection'; break; }
      const right = next.refs.map((r) => touchNode(r, line));
      for (const a of left) for (const b of right) {
        const e = FB.makeEdge(a.id, b.id, { label: op.label, stroke: op.stroke, head: op.head, bidir: op.bidir });
        g.edges.push(e); lineMap.edges[e.id] = line; mark(line, e.id);
      }
      left = right; i = next.end;
    }
    if (bad) { errors.push({ line, msg: bad }); continue; }
    if (text.slice(i).trim()) errors.push({ line, msg: `Unexpected "${text.slice(i).trim().slice(0, 24)}"` });
  }
  if (groupStack.length) errors.push({ line: stmts.length ? stmts[stmts.length - 1].line : 0, msg: `Subgraph "${groupStack[groupStack.length - 1].name}" is missing "end"` });
  return { graph: g, errors, partial, lineMap };
};

/** Top-level parse. mode:'strict' fails on any error; 'lenient' skips bad lines. */
/** opts.defaultArrowStyle replaces the legacy Settings.get('arrowStyle') read. */
FB.parseMermaid = (text, opts) => {
  const stmts = FB.splitStatements(text);
  if (!stmts.length) return { graph: null, errors: [{ line: 0, msg: 'Paste a Mermaid flowchart, starting with "flowchart LR".' }], partial: [], lineMap: null };
  let headerIdx = -1;
  for (let i = 0; i < stmts.length; i++) {
    if (!/^%%\{/.test(stmts[i].text)) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    return { graph: null, errors: [{ line: 0, msg: 'Paste a Mermaid flowchart, starting with "flowchart LR".' }], partial: [], lineMap: null };
  }
  const header = stmts[headerIdx];
  const hm = /^(flowchart|graph)(?:\s+(LR|RL|TB|TD|BT))?\s*$/i.exec(header.text);
  if (!hm) {
    const kind = header.text.split(/\s+/)[0];
    return { graph: null, errors: [{ line: header.line, msg: `"${kind}" diagrams aren't supported yet. FlowBlocks reads flowchart / graph.` }], partial: [], lineMap: null };
  }
  try {
    const bodyStmts = stmts.filter((_, idx) => idx !== headerIdx);
    return FB.parsers.flowchart(bodyStmts, hm, opts);
  } catch (err) {
    FB.log('ERROR', 'parser_crash', { err: String(err) });
    return { graph: null, errors: [{ line: 0, msg: 'The parser hit an unexpected problem. Your canvas is unchanged.' }], partial: [], lineMap: null };
  }
};

/* FlowBlocks core — Mermaid id sanitising.
 * Ported verbatim from public/legacy/flowblocks.html (lines 1970–1983); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from '../namespace.js';

/* ---------- Mermaid ids ---------- */
FB.sanitizeId = (s) => {
  let id = String(s || '').normalize('NFKD').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '');
  if (!id) id = 'node';
  if (/^\d/.test(id)) id = 'n' + id;
  if (/^(end|graph|flowchart|subgraph|class|classDef|style|click|linkStyle|direction)$/i.test(id)) id = id + '_';
  return id;
};
FB.ensureMermaidIds = (g) => {
  const used = new Set();
  const take = (want) => { let id = want, i = 2; while (used.has(id)) id = `${want}_${i++}`; used.add(id); return id; };
  for (const n of g.nodes) n.mermaidId = take(FB.sanitizeId(n.mermaidId || n.label));
  for (const gr of g.groups) gr.mermaidId = take(FB.sanitizeId(gr.mermaidId || gr.name));
};

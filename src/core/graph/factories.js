/* FlowBlocks core — GraphIR factories.
 * Ported verbatim from public/legacy/flowblocks.html (lines 1479–1497); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from './namespace.js';

/** @returns {GraphIR} */
FB.emptyGraph = (name) => ({
  project: { id: FB.uid('prj'), name: name || 'Untitled system', createdAt: FB.now(), updatedAt: FB.now() },
  board: { direction: 'LR', arrowStyle: 'curved' },
  nodes: [], edges: [], groups: [], modules: [], notes: [],
  metadata: { classDefs: {}, unsupported: [], schema: 2 }
});

/** @returns {FBNode} */
FB.makeNode = (label, extra) => Object.assign({
  id: FB.uid('n'), mermaidId: '', label: label || 'Block', shape: 'rect', type: '', status: '',
  description: '', tags: [], owner: '', x: 0, y: 0, scale: 1.0, parent: null, classes: [], style: ''
}, extra || {});

/** @returns {FBEdge} */
FB.makeEdge = (source, target, extra) => Object.assign({
  id: FB.uid('e'), source, target, label: '', relationshipType: '', description: '',
  stroke: 'solid', head: 'arrow', bidir: false, arrowStyle: 'auto'
}, extra || {});

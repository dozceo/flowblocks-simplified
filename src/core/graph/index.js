/* FlowBlocks graph engine — public API.
 * Pure JavaScript, no React, no DOM. Consumed by the editor, AI, repository import, 3D,
 * version diff, workers and tests. Registration order mirrors the legacy file. */
import { FB } from './namespace.js';
import './ids.js';
import './clone.js';
import './factories.js';
import './indexing.js';
import './delta.js';
import './stress.js';
import './analysis/depth.js';
import './mermaid/mermaidIds.js';
import './mermaid/parser.js';
import './mermaid/serializer.js';
import './mermaid/reconcile.js';
import './modules.js';
import './mutations.js';
import './layout/algorithms.js';
import './analysis/diff.js';
import './operations.js';
import './analysis/analyze.js';
import './search.js';
import './templates.js';

export { FB };

export const {
  // ids & utils
  uid, now, clamp, log, EPHEMERAL_KEYS,
  // cloning
  clone, cloneData, cloneSanitized, unclonableKeys, trackMutation,
  // factories
  emptyGraph, makeNode, makeEdge,
  // indexing
  buildIndex, index, GridIndex,
  // history deltas
  CHANGE_KINDS, HISTORY_BUDGET, CHECKPOINT_EVERY, entityEq, changeRecord, applyDeltaOps, histBytes,
  // stress
  generateStress,
  // depth (3D)
  depth,
  // mermaid
  sanitizeId, ensureMermaidIds, SHAPE_SYNTAX, SHAPE_NAMES, splitStatements, parsers, parseMermaid,
  matchSubgraphEnd, serialize, reconcile, placeNewNodes,
  // modules
  visibleModel, isDescendantOf, modulePath, isNodeLocked, moduleIO,
  // mutations
  mut,
  // layout
  layout, layoutTree, layoutRadial, layoutSwimlanes, layoutModuleOverview, layoutCluster, layoutSmart, runLayout,
  // diff & analysis
  diff, diffSummary, analyze,
  // operations
  OP_TYPES, resolveNode, applyOp, applyOps, describeOp, validateProposal,
  // search & templates
  fuzzy, searchNodes, TEMPLATES, EXAMPLE
} = FB;

/** Let a host (the editor store) serve its live index for its live graph — replaces the
 * legacy `Store.idx` peek inside FB.index. Pass null to clear. */
export function setIndexResolver(fn) { FB.indexResolver = typeof fn === 'function' ? fn : null; }

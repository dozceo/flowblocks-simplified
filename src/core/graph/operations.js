/* FlowBlocks core — Typed AI/editor operations: validation and application.
 * Ported verbatim from public/legacy/flowblocks.html (lines 3564–3723); pure and DOM-free.
 * Parity with the legacy editor is enforced by tests/core/parity.test.mjs. */
import { FB } from './namespace.js';

/* ============================================================================
 * AI OPERATIONS — validation + application. Invalid ops never touch GraphIR.
 * ==========================================================================*/
FB.OP_TYPES = ['createNode', 'updateNode', 'renameNode', 'deleteNode', 'createEdge', 'updateEdge', 'deleteEdge', 'createGroup', 'createModule', 'moveNodeToModule', 'addNote', 'addDecision', 'addAssumption', 'addRisk', 'changeLayout'];
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const optStr = (v) => v === undefined || v === null || typeof v === 'string';

/** Resolve a node reference: internal id, tempId, mermaidId, or exact label. */
FB.resolveNode = (g, ref, temps) => {
  if (!isStr(ref)) return null;
  if (temps && temps.has(ref)) return temps.get(ref);
  const r = ref.trim();
  const byId = g.nodes.find((n) => n.id === r) || g.nodes.find((n) => n.mermaidId === r);
  if (byId) return byId.id;
  const lower = r.toLowerCase();
  const byLabel = g.nodes.filter((n) => n.label.toLowerCase() === lower);
  return byLabel.length === 1 ? byLabel[0].id : null;
};

/** Validate & apply one op onto draft g. Returns {ok, error?, effect}. temps: Map tempId→nodeId */
FB.applyOp = (g, op, temps, ctx) => {
  if (!op || typeof op !== 'object' || !FB.OP_TYPES.includes(op.op)) return { ok: false, error: `Unknown operation "${op && op.op}"` };
  const a = op.args && typeof op.args === 'object' ? op.args : {};
  const need = (ref, what) => { const id = FB.resolveNode(g, ref, temps); if (!id) throw new Error(`${what} "${ref}" not found`); return id; };
  try {
    switch (op.op) {
      case 'createNode': {
        if (!isStr(a.label)) throw new Error('createNode needs a label');
        if (!optStr(a.description) || !optStr(a.type)) throw new Error('createNode fields must be text');
        let parent = ctx || null;
        if (isStr(a.moduleId)) { const m = g.modules.find((x) => x.id === a.moduleId || x.name.toLowerCase() === a.moduleId.toLowerCase()); if (m) parent = m.id; }
        const shape = FB.SHAPE_NAMES.includes(a.shape) ? a.shape : 'rect';
        const n = FB.makeNode(a.label.trim().slice(0, 120), { description: a.description || '', type: a.type || '', shape, parent, x: NaN, y: NaN });
        g.nodes.push(n);
        if (isStr(a.tempId)) temps.set(a.tempId, n.id);
        temps.set(n.label, n.id);
        return { ok: true, effect: { kind: 'nodeAdded', id: n.id } };
      }
      case 'renameNode': case 'updateNode': {
        const id = need(a.nodeId || a.node || a.id, 'Block');
        const n = g.nodes.find((x) => x.id === id);
        const label = op.op === 'renameNode' ? (a.label || a.newLabel || a.name) : a.label;
        if (op.op === 'renameNode' && !isStr(label)) throw new Error('renameNode needs a new label');
        if (isStr(label)) { n.label = label.trim().slice(0, 120); const m = g.modules.find((x) => x.nodeId === n.id); if (m) m.name = n.label; }
        for (const k of ['description', 'type', 'status', 'owner']) if (typeof a[k] === 'string') n[k] = a[k];
        if (Array.isArray(a.tags)) n.tags = a.tags.filter(isStr).map((t) => t.trim()).slice(0, 12);
        if (FB.SHAPE_NAMES.includes(a.shape)) n.shape = a.shape;
        return { ok: true, effect: { kind: 'nodeModified', id } };
      }
      case 'deleteNode': {
        const id = need(a.nodeId || a.node || a.id, 'Block');
        FB.mut.deleteNodes(g, [id]);
        return { ok: true, effect: { kind: 'nodeDeleted', id } };
      }
      case 'createEdge': {
        const s = need(a.source, 'Source'), t = need(a.target, 'Target');
        if (s === t) throw new Error('A block cannot connect to itself');
        if (g.edges.some((e) => e.source === s && e.target === t && (e.label || '') === (a.label || ''))) throw new Error('That connection already exists');
        const e = FB.makeEdge(s, t, { label: typeof a.label === 'string' ? a.label.slice(0, 80) : '', relationshipType: typeof a.relationshipType === 'string' ? a.relationshipType : '', stroke: a.style === 'dotted' ? 'dotted' : a.style === 'thick' ? 'thick' : 'solid' });
        g.edges.push(e);
        return { ok: true, effect: { kind: 'edgeAdded', id: e.id } };
      }
      case 'updateEdge': case 'deleteEdge': {
        let e = isStr(a.edgeId) ? g.edges.find((x) => x.id === a.edgeId) : null;
        if (!e && a.source && a.target) { const s = need(a.source, 'Source'), t = need(a.target, 'Target'); e = g.edges.find((x) => x.source === s && x.target === t); }
        if (!e) throw new Error('Connection not found');
        if (op.op === 'deleteEdge') { FB.mut.deleteEdges(g, [e.id]); return { ok: true, effect: { kind: 'edgeDeleted', id: e.id } }; }
        if (typeof a.label === 'string') e.label = a.label.slice(0, 80);
        if (typeof a.relationshipType === 'string') e.relationshipType = a.relationshipType;
        if (typeof a.description === 'string') e.description = a.description;
        if (a.newSource) e.source = need(a.newSource, 'Source');
        if (a.newTarget) e.target = need(a.newTarget, 'Target');
        return { ok: true, effect: { kind: 'edgeModified', id: e.id } };
      }
      case 'createGroup': case 'createModule': {
        if (!Array.isArray(a.nodeIds) || !a.nodeIds.length) throw new Error(`${op.op} needs nodeIds`);
        const ids = a.nodeIds.map((r) => need(r, 'Block'));
        const r = op.op === 'createGroup' ? FB.mut.createGroup(g, ids, isStr(a.name) ? a.name : 'Group') : FB.mut.createModule(g, ids, isStr(a.name) ? a.name : 'Module');
        if (!r) throw new Error('Nothing to group');
        if (op.op === 'createModule') { const mn = g.nodes.find((n) => n.id === r.nodeId); temps.set(mn.label, mn.id); if (isStr(a.tempId)) temps.set(a.tempId, mn.id); }
        return { ok: true, effect: { kind: op.op === 'createModule' ? 'moduleAdded' : 'groupAdded', id: r.id } };
      }
      case 'moveNodeToModule': {
        const id = need(a.nodeId, 'Block');
        const mref = a.moduleId;
        let mod = g.modules.find((m) => m.id === mref || m.name.toLowerCase() === String(mref || '').toLowerCase());
        if (!mod && isStr(mref)) { const mnid = FB.resolveNode(g, mref, temps); mod = g.modules.find((m) => m.nodeId === mnid); }
        if (!mod) throw new Error(`Module "${mref}" not found`);
        if (!FB.mut.moveToModule(g, id, mod.id)) throw new Error('That move would nest a module inside itself');
        return { ok: true, effect: { kind: 'nodeModified', id } };
      }
      case 'addNote': case 'addDecision': case 'addAssumption': case 'addRisk': {
        const kind = { addNote: 'note', addDecision: 'decision', addAssumption: 'assumption', addRisk: 'risk' }[op.op];
        if (!isStr(a.title)) throw new Error(`${op.op} needs a title`);
        let targetType = 'project', targetId = null;
        if (isStr(a.targetId)) { const id = FB.resolveNode(g, a.targetId, temps); if (id) { targetId = id; targetType = g.modules.some((m) => m.nodeId === id) ? 'module' : 'node'; } }
        const nt = { id: FB.uid('note'), kind, title: a.title.slice(0, 140), body: typeof a.body === 'string' ? a.body.slice(0, 2000) : '', targetType, targetId, createdVersion: '', createdAt: FB.now() };
        g.notes.push(nt);
        return { ok: true, effect: { kind: 'noteAdded', id: nt.id } };
      }
      case 'changeLayout': {
        const d = String(a.direction || '').toUpperCase().replace('TD', 'TB');
        if (!['LR', 'RL', 'TB', 'BT'].includes(d)) throw new Error('changeLayout direction must be LR, RL, TB or BT');
        g.board.direction = d;
        return { ok: true, effect: { kind: 'layout', direction: d } };
      }
    }
  } catch (err) {
    return { ok: false, error: err.message };
  }
  return { ok: false, error: 'Unhandled operation' };
};

/** Apply a list of ops to a clone. Returns {graph, results[]} — never mutates input. */
FB.applyOps = (g, ops, ctx, enabledMask) => {
  const draft = FB.clone(g);
  const temps = new Map();
  const results = ops.map((op, i) => {
    if (enabledMask && !enabledMask[i]) return { ok: true, skipped: true };
    const snapshot = JSON.stringify(draft);
    const r = FB.applyOp(draft, op, temps, ctx);
    if (!r.ok) { // roll back partial writes of the failed op
      const restored = JSON.parse(snapshot); Object.keys(draft).forEach((k) => { draft[k] = restored[k]; });
    }
    return r;
  });
  return { graph: draft, results };
};

FB.describeOp = (op) => {
  const a = op.args || {};
  switch (op.op) {
    case 'createNode': return { sign: '+', text: `Add block “${a.label}”` };
    case 'renameNode': return { sign: '~', text: `Rename “${a.nodeId}” to “${a.label || a.newLabel}”` };
    case 'updateNode': return { sign: '~', text: `Update “${a.nodeId}”` };
    case 'deleteNode': return { sign: '−', text: `Remove block “${a.nodeId}”` };
    case 'createEdge': return { sign: '+', text: `Connect ${a.source} → ${a.target}${a.label ? ` (${a.label})` : ''}` };
    case 'updateEdge': return { sign: '~', text: `Update connection ${a.edgeId || `${a.source} → ${a.target}`}` };
    case 'deleteEdge': return { sign: '−', text: `Remove connection ${a.edgeId || `${a.source} → ${a.target}`}` };
    case 'createGroup': return { sign: '+', text: `Group ${(a.nodeIds || []).length} blocks as “${a.name || 'Group'}”` };
    case 'createModule': return { sign: '+', text: `Create module “${a.name || 'Module'}” from ${(a.nodeIds || []).length} blocks` };
    case 'moveNodeToModule': return { sign: '~', text: `Move “${a.nodeId}” into ${a.moduleId}` };
    case 'addNote': case 'addDecision': case 'addAssumption': case 'addRisk': return { sign: '+', text: `${op.op.slice(3)}: ${a.title}` };
    case 'changeLayout': return { sign: '~', text: `Change direction to ${a.direction}` };
    default: return { sign: '?', text: op.op };
  }
};

/** Strictly shape-check an AI response object before anything else touches it. */
FB.validateProposal = (obj) => {
  if (!obj || typeof obj !== 'object') return { ok: false, error: 'AI response was not an object' };
  if (!Array.isArray(obj.operations)) return { ok: false, error: 'AI response had no "operations" list' };
  if (obj.operations.length > 60) return { ok: false, error: 'AI proposed more than 60 operations — narrow the request' };
  const ops = [];
  for (const raw of obj.operations) {
    if (!raw || typeof raw !== 'object' || typeof raw.op !== 'string') continue;
    ops.push({ op: raw.op, args: raw.args && typeof raw.args === 'object' ? raw.args : {}, reason: typeof raw.reason === 'string' ? raw.reason : '' });
  }
  return { ok: true, summary: typeof obj.summary === 'string' ? obj.summary : '', operations: ops };
};

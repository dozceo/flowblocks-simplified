/* Client AI service — talks only to the managed `aiGateway` Cloud Function. No model key ever
 * lives in this bundle; the browser never even sees one (see functions/ai.js). This replaces the
 * legacy editor's GeminiAdapter + Bridge.aiRequest relay for the in-process editor: same system
 * prompts, same context-building rules, same JSON contract, just called directly instead of
 * proxied through postMessage from inside an iframe.
 *
 * The gateway is request/response (a Cloud Functions callable can't stream), so `ask()` resolves
 * once with the full answer rather than delivering token-by-token text — the same simplification
 * the legacy adapter already made for its own EXTERNAL_MODE path (`Gemini.stream`'s comment). */
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '../firebase/config.js';
import { isDescendantOf, index as buildLiveIndex } from '../core/graph/index.js';

export const OPS_SYSTEM = `You modify system diagrams inside FlowBlocks, a visual systems design tool.
You receive a JSON description of part of a system graph and a request. Respond with ONLY a JSON object:
{"summary": "one or two sentences describing the change", "operations": [{"op": "...", "args": {...}, "reason": "short why"}]}

Operations and args:
- createNode {tempId, label, type?, description?, shape?}  (tempId like "new1" lets later operations reference the new block)
- updateNode {nodeId, label?, description?, type?, status? ("planned"|"in progress"|"done"|"blocked"), tags?, owner?}
- renameNode {nodeId, label}
- deleteNode {nodeId}
- createEdge {source, target, label?, relationshipType?}
- updateEdge {edgeId, label?, relationshipType?, newSource?, newTarget?}
- deleteEdge {edgeId}  or  {source, target}
- createGroup {name, nodeIds}
- createModule {name, nodeIds, tempId?}
- moveNodeToModule {nodeId, moduleId}
- addNote | addDecision | addAssumption | addRisk {targetId?, title, body}
- changeLayout {direction: "LR"|"TB"|"RL"|"BT"}

Rules:
- Reference existing blocks by their "id" from the context. Reference new blocks by tempId.
- Keep changes minimal and focused on the request. Do not recreate blocks that exist.
- Blocks with "context": true are neighbors shown for orientation; change them only if the request needs it.
- Shapes: rect, round, stadium, cylinder (data stores), diamond (decisions), hexagon, subroutine, circle.
- Labels are short (1–4 words). Maximum 40 operations.
- If the request cannot be done, return an empty operations list and explain in summary.`;

export const ASK_SYSTEM = `You are the analysis assistant inside FlowBlocks, a visual systems design tool. You receive a JSON description of a system graph (blocks, connections, modules, annotations) and a question.
Answer concisely and concretely in Markdown. Refer to blocks by their label in bold. Frame risks and bottlenecks as observations to verify, not certainties. Do not invent blocks that are not in the graph unless you are clearly proposing additions. Prefer short paragraphs or bullets; stay under 250 words unless asked for more.`;

export class AIUnavailableError extends Error {
  constructor(message) { super(message || 'AI is unavailable right now.'); this.name = 'AIUnavailableError'; }
}

/** One call to the managed gateway. Mirrors the legacy GeminiAdapter._body/generate contract. */
export async function generate({ system, prompt, json, temperature, history, signal } = {}) {
  if (!functions) throw new AIUnavailableError('AI is unavailable right now.');
  if (signal?.aborted) { const e = new Error('Stopped'); e.code = 'ABORT'; throw e; }
  // aiGateway rejects unauthenticated calls — fail fast with the same error instead of a doomed round trip
  if (!auth?.currentUser) { const e = new Error('Sign in required to use AI.'); e.code = 'AUTH'; throw e; }
  try {
    const { data } = await httpsCallable(functions, 'aiGateway')({
      system, prompt, json: !!json, temperature: temperature ?? 0.3,
      history: Array.isArray(history) ? history.slice(-6).map((m) => ({ role: m.role, text: m.text })) : undefined
    });
    return data.text;
  } catch (err) {
    // Only the plan allowance is an upgrade moment; burst limits and model-side 429s just mean "wait".
    if (err?.code === 'functions/resource-exhausted') { const e = new Error(err.message || 'AI request allowance is used up.'); e.code = err.details?.code === 'AI_LIMIT_REACHED' ? 'LIMIT' : 'RATE'; e.details = err.details; throw e; }
    if (err?.code === 'functions/invalid-argument' && err.details?.code === 'AI_REQUEST_TOO_LARGE') { const e = new Error(err.message); e.code = 'TOO_LARGE'; throw e; }
    if (err?.code === 'functions/unauthenticated') { const e = new Error('Sign in required to use AI.'); e.code = 'AUTH'; throw e; }
    throw new Error(err?.message || 'Could not reach the AI service.');
  }
}

/** Ported from GeminiAdapter.parseJSON — strips code fences and recovers from a truncated/extra-text response. */
export function parseJSON(text) {
  let t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t); }
  catch {
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fall through */ } }
    throw new Error('The AI returned malformed JSON. Nothing was changed.');
  }
}

/** Ported from the legacy AI.context(): scope is selection+neighbors, else the active module,
 * else (capped) the whole system — never the whole project silently. Returns what's shown in the
 * AI dock's "what Gemini will see" pill (`label`) alongside the actual payload sent. */
export function buildAIContext(graph, { selectedNodeIds = [], activeModuleId = null } = {}) {
  const idx = buildLiveIndex(graph);
  const sel = selectedNodeIds.filter((id) => idx.nodes.has(id));
  let nodeIds, label;
  const neighbors = new Set();
  if (sel.length) {
    const s = new Set(sel);
    for (const m of graph.modules) if (s.has(m.nodeId)) for (const n of graph.nodes) if (isDescendantOf(graph, n.id, m.id, idx)) s.add(n.id);
    for (const e of graph.edges) { if (s.has(e.source) && !s.has(e.target)) neighbors.add(e.target); if (s.has(e.target) && !s.has(e.source)) neighbors.add(e.source); }
    nodeIds = [...s, ...neighbors];
    label = `${sel.length} selected block${sel.length > 1 ? 's' : ''}${neighbors.size ? ` + ${neighbors.size} neighbor${neighbors.size > 1 ? 's' : ''}` : ''}`;
  } else if (activeModuleId) {
    const m = idx.modules.get(activeModuleId);
    nodeIds = graph.nodes.filter((n) => isDescendantOf(graph, n.id, activeModuleId, idx)).map((n) => n.id);
    const inScope = new Set(nodeIds);
    for (const e of graph.edges) { const a = inScope.has(e.source), b = inScope.has(e.target); if (a && !b) neighbors.add(e.target); if (b && !a) neighbors.add(e.source); }
    nodeIds = [...nodeIds, ...neighbors];
    label = `Module ${m ? m.name : ''} (${nodeIds.length - neighbors.size} blocks)`;
  } else {
    nodeIds = graph.nodes.map((n) => n.id).slice(0, 300);
    label = `Whole system (${graph.nodes.length} blocks)`;
  }
  const set = new Set(nodeIds);
  const payload = {
    direction: graph.board.direction,
    blocks: nodeIds.map((id) => {
      const n = idx.nodes.get(id); const mod = n.parent ? idx.modules.get(n.parent) : null; const isMod = idx.moduleByNode.get(id);
      return Object.assign({ id, label: n.label },
        n.type ? { type: n.type } : {}, n.status ? { status: n.status } : {},
        n.description ? { description: n.description.slice(0, 200) } : {}, (n.tags || []).length ? { tags: n.tags } : {},
        mod ? { insideModule: mod.name } : {}, isMod ? { isModule: true, moduleId: isMod.id } : {}, neighbors.has(id) ? { context: true } : {});
    }),
    connections: graph.edges.filter((e) => set.has(e.source) && set.has(e.target)).map((e) => Object.assign({ id: e.id, source: e.source, target: e.target }, e.label ? { label: e.label } : {}, e.relationshipType ? { relationshipType: e.relationshipType } : {})),
    annotations: graph.notes.filter((n) => !n.targetId || set.has(n.targetId)).slice(0, 40).map((n) => ({ kind: n.kind, title: n.title, on: n.targetId || 'system' }))
  };
  if (graph.modules.length) payload.modules = graph.modules.map((m) => ({ id: m.id, name: m.name }));
  // CAG summary key for this scope; null when scoped to a specific selection (legacy AI.context)
  const scopeKey = sel.length ? null : activeModuleId ? `module-${activeModuleId}` : 'project';
  return { label, payload, count: nodeIds.length, nodeIds, scopeKey };
}

/** Ask mode: read-only, returns Markdown text. Never touches the graph.
 * `memory` (remembered facts) extends the system prompt; `augment` (Rich Memory CAG summary + RAG
 * hits) follows the system context in the user prompt, exactly where the legacy editor put it. */
export async function ask({ graph, prompt, selectedNodeIds, activeModuleId, history, signal, memory = '', augment = '' }) {
  const ctx = buildAIContext(graph, { selectedNodeIds, activeModuleId });
  const userPrompt = `Request: ${prompt}\n\nSystem context — ${ctx.label}:\n${JSON.stringify(ctx.payload)}${augment}`;
  const text = await generate({ system: ASK_SYSTEM + memory, prompt: userPrompt, temperature: 0.4, history, signal });
  return { text, context: ctx };
}

/** Plan/Build mode: returns a validated-shape response (still just data — FB.validateProposal in
 * graphActions.previewProposal is what actually gate-checks it before anything touches GraphIR). */
export async function plan({ graph, prompt, selectedNodeIds, activeModuleId, history, signal, memory = '', augment = '' }) {
  const ctx = buildAIContext(graph, { selectedNodeIds, activeModuleId });
  const userPrompt = `Request: ${prompt}\n\nSystem context — ${ctx.label}:\n${JSON.stringify(ctx.payload)}${augment}`;
  const text = await generate({ system: OPS_SYSTEM + memory, prompt: userPrompt, json: true, temperature: 0.25, history, signal });
  return { response: parseJSON(text), context: ctx };
}

export const GEN_SYSTEM = `You write Mermaid flowcharts. Output ONLY valid Mermaid flowchart source, no code fences, no commentary.
Start with "flowchart LR". Use short readable ids and labels in brackets, e.g. Auth[Auth service]. Use [( )] for data stores, { } for decisions, ([ ]) for start/end points. Label connections with |text| where it clarifies what flows. Use subgraph ... end for clear boundaries. Aim for 6 to 25 blocks.`;

/** Legacy AI.generateProject — "Describe with AI": returns Mermaid source for a described system. */
export async function generateMermaid(description) {
  const text = await generate({ system: GEN_SYSTEM, prompt: description, temperature: 0.5 });
  return text.replace(/^```(?:mermaid)?\s*/i, '').replace(/```\s*$/, '').trim();
}

/** Legacy AI.explainDiff — 2–4 plain sentences from deterministic diff facts only. */
export async function explainDiff(facts) {
  return generate({ system: 'Explain architecture changes between two versions of a system in 2–4 plain sentences. Use only the facts given; do not invent changes.', prompt: JSON.stringify(facts), temperature: 0.3 });
}

/** Legacy AI._tryAutoExtract — every few turns, distil 1–2 durable facts from the conversation. */
export async function extractFacts(convo) {
  const text = await generate({ system: 'Extract 1-2 key facts worth remembering from this conversation. Return ONLY a JSON array of strings, each a single concise fact. If nothing worth remembering, return []. Max 2 items.', prompt: convo, json: true, temperature: 0.2 });
  const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { const v = JSON.parse(t); return Array.isArray(v) ? v : []; } catch { return []; }
}

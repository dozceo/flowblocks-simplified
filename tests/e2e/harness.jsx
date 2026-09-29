/* E2E harness: the real native editor (EditorShell + store + actions + global CSS) mounted without
 * auth or Firebase, on a fixture graph. Served only by the Vite dev server (tests/e2e/*.test.mjs);
 * never part of the production build. Query params:
 *   g=example|fixture|stress   graph to load (legacy seed example, tests/fixtures/graphir/nested-modules.json,
 *                        or a generated stress graph: &kind=branch|chain|hub|cycles|disconnected|modules &n=1000)
 *   plan=free|pro|max    entitlements (default max, i.e. everything unlocked) */
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/styles/tokens.css';
import '../../src/components/ui/ui.css';
import '../../src/styles/shell.css';
import '../../src/styles/subscription.css';
import '../../src/styles/motion.css';
import '../../src/styles/fb-editor-host.css';
import '../../src/styles/fb-editor.css';
import '../../src/styles/fb-editor-fixes.css'; // same stylesheet stack as src/main.jsx
import ToastHost from '../../src/components/ui/Toast.jsx';
import EditorShell from '../../src/features/editor/EditorShell.jsx';
import { createEditorStore } from '../../src/features/editor/state/createEditorStore.js';
import { createGraphActions } from '../../src/features/editor/state/graphActions.js';
import { EXAMPLE, generateStress, parseMermaid, runLayout } from '../../src/core/graph/index.js';
import { entitlementsFor } from '../../src/features/entitlements.js';
import fixture from '../fixtures/graphir/nested-modules.json';

const q = new URLSearchParams(location.search);
function stressGraph() {
  const g = generateStress(q.get('kind') || 'branch', Number(q.get('n')) || 1000, { varied: true });
  const pos = runLayout('smart', g.nodes, g.edges, 'LR', {});
  for (const n of g.nodes) { const p = pos.get(n.id); if (p) { n.x = p.x; n.y = p.y; } }
  return g;
}
const graph = q.get('g') === 'fixture' ? structuredClone(fixture) : q.get('g') === 'stress' ? stressGraph() : parseMermaid(EXAMPLE).graph;
graph.project = { ...(graph.project || {}), id: graph.project?.id || 'e2e', name: graph.project?.name || 'E2E system' };
const plan = q.get('plan') || 'max';
const entitlements = { plan, ...entitlementsFor(plan) };

const upgrades = [];
const store = createEditorStore({ onNotice: () => {} });
store.load({ graph, versions: [], headVersionId: null, viewports: {} });
const sizerBox = { get: null };
const actions = createGraphActions(store, { notify: () => {}, track: () => {}, getSizer: () => (sizerBox.get ? sizerBox.get() : null) });

// Test hooks: state is asserted through the store, never through private component internals.
window.__fb = { store, actions, upgrades, ready: false };

createRoot(document.getElementById('root')).render(<>
  <EditorShell store={store} actions={actions} sizerBox={sizerBox} entitlements={entitlements} aiUsage={null} saveStatus="Saved"
    onHome={() => {}} onUpgradePrompt={(action, benefit) => upgrades.push({ action, benefit })} track={() => {}} />
  <ToastHost />
</>);
requestAnimationFrame(() => requestAnimationFrame(() => { window.__fb.ready = true; }));

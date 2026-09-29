/* Page-level E2E harness: the real EditorPage (autosave controller, conflict flow, launch screen,
 * editor shell) with only the Firebase-backed services replaced by tests/e2e/fakes/* through Vite
 * aliases set up in page.e2e.test.mjs. Dev-server only.
 *   ?open=conflict   the project opens with unsynced local edits that conflict with the cloud */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '../../src/styles/tokens.css';
import '../../src/components/ui/ui.css';
import '../../src/styles/shell.css';
import '../../src/styles/subscription.css';
import '../../src/styles/motion.css';
import '../../src/styles/fb-editor-host.css';
import '../../src/styles/fb-editor.css';
import '../../src/styles/fb-editor-fixes.css';
import ToastHost from '../../src/components/ui/Toast.jsx';
import EditorPage from '../../src/pages/EditorPage.jsx';
import { createProjectRecord } from '../../src/services/projectState.js';

const S = (window.__svc = window.__svc || { projects: new Map(), saves: [], conflictNext: false, created: [] });
const node = (id, label, x) => ({ id, mermaidId: id, label, shape: 'rect', type: '', status: '', description: '', tags: [], owner: '', x, y: 0, scale: 1, parent: null, classes: [], style: '' });
const cloudRecord = createProjectRecord('p1', 'Payments');
cloudRecord.graph.nodes.push(node('a', 'API', 0), node('b', 'Ledger', 260));
cloudRecord.graph.edges.push({ id: 'e1', source: 'a', target: 'b', label: '' });
const cloud = { id: 'p1', ownerUid: 'u1', workspaceId: 'personal_u1', name: 'Payments', revision: 3, updatedAtMs: Date.now(), serializedState: JSON.stringify(cloudRecord) };
if (new URLSearchParams(location.search).get('open') === 'conflict') {
  const local = structuredClone(cloudRecord);
  local.graph.nodes.push(node('c', 'Fraud check', 520));
  cloud.openAs = { ...cloud, revision: 2, pending: true, conflict: true, serializedState: JSON.stringify(local) };
}
S.projects.set('p1', cloud);

createRoot(document.getElementById('root')).render(<>
  <ToastHost />
  <MemoryRouter initialEntries={['/app/p1']}>
    <Routes>
      <Route path="/app/:projectId" element={<EditorPage />} />
      <Route path="*" element={<p id="elsewhere">left the editor</p>} />
    </Routes>
  </MemoryRouter>
</>);

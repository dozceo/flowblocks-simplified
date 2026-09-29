/* E2E harness for page-level sheets that need Firebase in the app (ConflictSheet), mounted with
 * fake service callbacks. Dev-server only. ?case=conflict|deleted|error */
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/styles/tokens.css';
import '../../src/components/ui/ui.css';
import '../../src/styles/shell.css';
import '../../src/styles/subscription.css';
import '../../src/styles/motion.css';
import ConflictSheet from '../../src/components/ConflictSheet.jsx';
import { createProjectRecord } from '../../src/services/projectState.js';

const kase = new URLSearchParams(location.search).get('case') || 'conflict';
const node = (id, label, x) => ({ id, mermaidId: id, label, shape: 'rect', type: '', status: '', description: '', tags: [], owner: '', x, y: 0, scale: 1, parent: null, classes: [], style: '' });
const cloudRecord = createProjectRecord('p1', 'Payments');
cloudRecord.graph.nodes.push(node('a', 'API', 0), node('b', 'Ledger', 200));
cloudRecord.graph.edges.push({ id: 'e1', source: 'a', target: 'b', label: '' });
const localRecord = structuredClone(cloudRecord);
localRecord.graph.nodes.push(node('c', 'Fraud check', 400));
const cloud = { id: 'p1', revision: 4, updatedAtMs: Date.UTC(2026, 8, 29, 10, 4), serializedState: JSON.stringify(cloudRecord) };

window.__calls = [];
const call = (name) => (...args) => { window.__calls.push({ name, revision: args[0]?.revision }); };
const loadCloud = () => kase === 'error' ? Promise.reject(new Error('Offline.')) : Promise.resolve(kase === 'deleted' ? null : cloud);

createRoot(document.getElementById('root')).render(<ConflictSheet
  loadCloud={loadCloud} localRecord={() => localRecord}
  onKeepLocal={call('keepLocal')} onLoadCloud={call('loadCloud')} onSaveAsNew={call('saveAsNew')} onExport={call('export')} onLater={call('later')} />);

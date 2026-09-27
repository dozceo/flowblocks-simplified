import test from 'node:test';
import assert from 'node:assert/strict';
import { persistedProjectState, createProjectRecord } from '../src/services/projectState.js';

test('a pre-existing project record (no GitHub fields) round-trips unchanged through persistedProjectState', () => {
  const record = createProjectRecord('proj_1', 'Legacy project');
  record.graph.nodes.push({
    id: 'n1', mermaidId: '', label: 'Node', shape: 'rect', type: '', status: '', description: '',
    tags: [], owner: '', x: 0, y: 0, scale: 1, parent: null, classes: [], style: ''
  });
  const before = structuredClone(record);

  const state = persistedProjectState(record);

  assert.deepEqual(record, before, 'persistedProjectState must not mutate its input');
  assert.deepEqual(state.nodes, record.graph.nodes);
  assert.equal(state.canvas.metadata.github, undefined, 'a legacy record with no github metadata must stay absent, not defaulted in a way that changes its shape');
});

test('repoSources on a node and metadata.github are passed through untouched — purely additive, no schema change required', () => {
  const record = createProjectRecord('proj_2', 'GitHub-imported project');
  record.graph.metadata.github = {
    owner: 'acme', repo: 'widgets', branch: 'main', installationId: '123',
    lastAnalyzedSha: 'abc123', lastAnalyzedAt: Date.now()
  };
  record.graph.nodes.push({
    id: 'n1', label: 'Service',
    repoSources: [{ path: 'src/services', url: 'https://github.com/acme/widgets/blob/abc123/src/services' }]
  });

  const state = persistedProjectState(record);

  assert.equal(state.canvas.metadata.github.owner, 'acme');
  assert.equal(state.nodes[0].repoSources[0].path, 'src/services');
});

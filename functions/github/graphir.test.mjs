import test from 'node:test';
import assert from 'node:assert/strict';
import { repoIRToGraphIR } from './graphir.js';

function fixture(overrides = {}) {
  return {
    candidateModules: [
      { id: 'dir:src/services', label: 'Services', category: 'services', confidence: 0.7, evidence: ['3 files under src/services/'], sourceDirs: ['src/services'], includeByDefault: true },
      { id: 'dir:src/routes', label: 'Routes', category: 'routes', confidence: 0.5, evidence: ['1 file under src/routes/'], sourceDirs: ['src/routes'], includeByDefault: true },
      { id: 'dep:pg', label: 'Database', category: 'dataStores', confidence: 0.5, evidence: ['package.json dependency: pg'], sourceDirs: [], includeByDefault: true },
      { id: 'dir:lib', label: 'Lib', category: 'support', confidence: 0.15, evidence: ['1 file under lib/'], sourceDirs: ['lib'], includeByDefault: false }
    ],
    dependencies: [
      { id: 'edge:dir:src/routes->dir:src/services', source: 'dir:src/routes', target: 'dir:src/services', weight: 2 }
    ],
    groups: [],
    ...overrides
  };
}

test('every candidate module becomes a node matching the GraphIR node schema, included or not', () => {
  const repoIR = fixture();
  const { nodes, defaultInclude } = repoIRToGraphIR(repoIR, { owner: 'acme', repo: 'widgets', sha: 'abc123' });

  assert.equal(nodes.length, repoIR.candidateModules.length);
  for (const n of nodes) {
    assert.equal(typeof n.id, 'string');
    assert.equal(n.mermaidId, '');
    assert.equal(n.shape, 'rect');
    assert.equal(n.scale, 1.0);
    assert.equal(n.parent, null);
    assert.deepEqual(n.classes, []);
    assert.ok(Array.isArray(n.tags) && n.tags.includes('github-import'));
    assert.ok(Array.isArray(n.repoSources));
    assert.equal(typeof n.x, 'number');
    assert.equal(typeof n.y, 'number');
  }

  assert.deepEqual(defaultInclude, { 'dir:src/services': true, 'dir:src/routes': true, 'dep:pg': true, 'dir:lib': false });
});

test('repoSources are omitted (empty) for dependency-synthesized nodes with no real source directory', () => {
  const repoIR = fixture();
  const { nodes } = repoIRToGraphIR(repoIR, { owner: 'acme', repo: 'widgets', sha: 'abc123' });
  const dbNode = nodes.find((n) => n.id === 'dep:pg');
  assert.deepEqual(dbNode.repoSources, []);

  const servicesNode = nodes.find((n) => n.id === 'dir:src/services');
  assert.deepEqual(servicesNode.repoSources, [{ path: 'src/services', url: 'https://github.com/acme/widgets/blob/abc123/src/services' }]);
});

test('edges map 1:1 from repoIR.dependencies with the exact edge schema', () => {
  const repoIR = fixture();
  const { edges } = repoIRToGraphIR(repoIR, { owner: 'acme', repo: 'widgets', sha: 'abc123' });
  assert.equal(edges.length, 1);
  const [edge] = edges;
  assert.equal(edge.source, 'dir:src/routes');
  assert.equal(edge.target, 'dir:src/services');
  assert.equal(edge.relationshipType, 'imports');
  assert.equal(edge.stroke, 'solid');
  assert.equal(edge.head, 'arrow');
  assert.equal(edge.bidir, false);
  assert.equal(edge.description, '2× import reference');
});

test('no two nodes share exact layout coordinates', () => {
  const repoIR = fixture({
    candidateModules: [
      { id: 'a', label: 'A', category: 'services', confidence: 0.5, evidence: [], sourceDirs: ['a'], includeByDefault: true },
      { id: 'b', label: 'B', category: 'services', confidence: 0.5, evidence: [], sourceDirs: ['b'], includeByDefault: true },
      { id: 'c', label: 'C', category: 'services', confidence: 0.5, evidence: [], sourceDirs: ['c'], includeByDefault: true }
    ],
    dependencies: []
  });
  const { nodes } = repoIRToGraphIR(repoIR, {});
  const coords = nodes.map((n) => `${n.x},${n.y}`);
  assert.equal(new Set(coords).size, coords.length);
});

test('monorepo groups carry over member ids unchanged', () => {
  const repoIR = fixture({ groups: [{ id: 'group:packages/api', label: 'packages/api', memberIds: ['dir:src/services'] }] });
  const { groups } = repoIRToGraphIR(repoIR, {});
  assert.deepEqual(groups, [{ id: 'group:packages/api', label: 'packages/api', memberIds: ['dir:src/services'] }]);
});

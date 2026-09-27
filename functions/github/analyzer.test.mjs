import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRepository } from './analyzer.js';

function tree(paths) {
  return paths.map((path) => ({ path, size: 100 }));
}

test('classifies conventional directories, excludes noise/test/public directories', () => {
  const repoIR = analyzeRepository({
    tree: tree([
      'node_modules/foo/index.js',
      'src/services/orders.js',
      'src/services/payments.js',
      'src/routes/index.js',
      'src/components/App.jsx',
      'db/migrations/001_init.sql',
      'tests/orders.test.js',
      'public/logo.png'
    ])
  });

  assert.deepEqual(repoIR.directories.sort(), ['db/migrations', 'src/components', 'src/routes', 'src/services'].sort());
  assert.ok(repoIR.services.includes('dir:src/services'));
  assert.ok(repoIR.routes.includes('dir:src/routes'));
  assert.ok(repoIR.components.includes('dir:src/components'));
  assert.ok(repoIR.dataStores.includes('dir:db/migrations'));
  assert.ok(!repoIR.directories.some((d) => d.startsWith('node_modules') || d.startsWith('tests') || d.startsWith('public')));
  for (const c of repoIR.candidateModules) {
    assert.ok(c.confidence >= 0 && c.confidence <= 1);
    assert.ok(Array.isArray(c.evidence) && c.evidence.length > 0);
  }
});

test('package.json dependencies raise confidence and synthesize nodes with no matching directory', () => {
  const fileContents = new Map([['package.json', JSON.stringify({ dependencies: { express: '^4.0.0', pg: '^8.0.0' } })]]);
  const repoIR = analyzeRepository({
    tree: tree(['package.json', 'src/services/orders.js']),
    fileContents
  });

  const db = repoIR.candidateModules.find((c) => c.id === 'dep:pg');
  assert.ok(db, 'expected a synthesized Database node from the pg dependency');
  assert.equal(db.label, 'Database');
  assert.equal(db.category, 'dataStores');
  assert.equal(db.confidence, 0.5);

  const services = repoIR.candidateModules.find((c) => c.id === 'dir:src/services');
  assert.ok(services.confidence > 0.5, 'express dependency match should boost the services directory candidate above its base 0.5');
});

test('import-graph sampling records a weighted cross-directory edge and ignores absolute imports without evidence', () => {
  const fileContents = new Map([
    ['src/routes/index.js', "import { createOrder } from '../services/orders';\nimport Stripe from 'stripe';\n"]
  ]);
  const repoIR = analyzeRepository({
    tree: tree(['src/routes/index.js', 'src/services/orders.js']),
    fileContents
  });

  assert.equal(repoIR.dependencies.length, 1);
  const [edge] = repoIR.dependencies;
  assert.equal(edge.source, 'dir:src/routes');
  assert.equal(edge.target, 'dir:src/services');
  assert.equal(edge.weight, 1);

  const routes = repoIR.candidateModules.find((c) => c.id === 'dir:src/routes');
  assert.ok(routes.evidence.some((e) => e.includes('stripe')), 'a known external SDK import should still be recorded as evidence');
});

test('a repository at or over the work budget is marked analysisTruncated but never throws', () => {
  const paths = [];
  for (let i = 0; i < 600; i++) paths.push(`src/services/file${i}.js`);
  const repoIR = analyzeRepository({ tree: tree(paths) });

  assert.equal(repoIR.meta.analysisTruncated, true);
  assert.equal(repoIR.meta.fileCount, 600);
  assert.ok(repoIR.candidateModules.length > 0, 'partial results should still be returned, never an empty failure');
});

test('an empty repository analyzes to empty, non-throwing results', () => {
  const repoIR = analyzeRepository({ tree: [] });
  assert.deepEqual(repoIR.candidateModules, []);
  assert.deepEqual(repoIR.dependencies, []);
  assert.equal(repoIR.meta.analysisTruncated, false);
});

test('monorepo detection via root workspaces groups member candidates by package directory', () => {
  // Directory classification only inspects the top two path segments, so a package's own
  // directory name must itself land in the category table to be recognized as a candidate —
  // this fixture exercises that mechanism rather than claiming arbitrary package-name support.
  const fileContents = new Map([
    ['package.json', JSON.stringify({ workspaces: ['packages/*'] })]
  ]);
  const repoIR = analyzeRepository({
    tree: tree([
      'package.json',
      'packages/services/package.json',
      'packages/services/orders.js',
      'packages/components/package.json',
      'packages/components/App.jsx'
    ]),
    fileContents
  });

  assert.equal(repoIR.groups.length, 2);
  const servicesGroup = repoIR.groups.find((g) => g.label === 'packages/services');
  const componentsGroup = repoIR.groups.find((g) => g.label === 'packages/components');
  assert.ok(servicesGroup.memberIds.includes('dir:packages/services'));
  assert.ok(componentsGroup.memberIds.includes('dir:packages/components'));
});

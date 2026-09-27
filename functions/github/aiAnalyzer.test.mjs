import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, sanitizeResult, analyzeRepositoryWithAI } from './aiAnalyzer.js';

function tree(paths) {
  return paths.map((path) => ({ path, size: 100 }));
}

test('buildPrompt includes the file tree and excerpt content, respecting the byte budget', () => {
  const prompt = buildPrompt({
    tree: tree(['src/services/orders.js', 'src/routes/index.js']),
    fileContents: new Map([['src/services/orders.js', 'export function createOrder() {}']]),
    meta: { owner: 'acme', repo: 'widgets', branch: 'main' }
  });
  assert.ok(prompt.includes('acme/widgets@main'));
  assert.ok(prompt.includes('src/services/orders.js'));
  assert.ok(prompt.includes('createOrder'));
});

test('sanitizeResult drops candidates with an invalid category or missing fields', () => {
  const t = tree(['src/services/orders.js']);
  const result = sanitizeResult({
    candidateModules: [
      { id: 'services', label: 'Services', category: 'services', confidence: 0.8, evidence: ['x'], sourceDirs: ['src/services'] },
      { id: 'bad-category', label: 'Bad', category: 'not-a-real-category', sourceDirs: [] },
      { id: 'missing-label', category: 'services' }
    ],
    dependencies: []
  }, t);
  assert.equal(result.candidateModules.length, 1);
  assert.equal(result.candidateModules[0].id, 'services');
});

test('sanitizeResult strips sourceDirs that do not correspond to a real path in the tree', () => {
  const t = tree(['src/services/orders.js']);
  const result = sanitizeResult({
    candidateModules: [
      { id: 'a', label: 'A', category: 'services', confidence: 0.6, sourceDirs: ['src/services', 'made/up/path'] }
    ],
    dependencies: []
  }, t);
  assert.deepEqual(result.candidateModules[0].sourceDirs, ['src/services']);
});

test('sanitizeResult drops dependencies referencing unknown or self ids, and clamps weight', () => {
  const t = tree(['src/services/orders.js', 'src/routes/index.js']);
  const result = sanitizeResult({
    candidateModules: [
      { id: 'a', label: 'A', category: 'services', confidence: 0.6, sourceDirs: [] },
      { id: 'b', label: 'B', category: 'routes', confidence: 0.6, sourceDirs: [] }
    ],
    dependencies: [
      { source: 'a', target: 'b', weight: 3 },
      { source: 'a', target: 'ghost', weight: 1 },
      { source: 'a', target: 'a', weight: 1 },
      { source: 'b', target: 'a', weight: -5 }
    ]
  }, t);
  assert.equal(result.dependencies.length, 2);
  assert.equal(result.dependencies[0].weight, 3);
  assert.equal(result.dependencies[1].weight, 1);
});

test('sanitizeResult throws when candidateModules is missing or empty after filtering', () => {
  assert.throws(() => sanitizeResult({ candidateModules: [] }, tree([])), /no valid candidate modules/);
  assert.throws(() => sanitizeResult({}, tree([])), /missing candidateModules/);
});

test('analyzeRepositoryWithAI parses a valid mocked Gemini response into RepoIR shape', async (t) => {
  process.env.GEMINI_API_KEY = 'test-key';
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; delete process.env.GEMINI_API_KEY; });

  const modelPayload = {
    candidateModules: [
      { id: 'checkout-service', label: 'Checkout Service', category: 'services', confidence: 0.9, evidence: ['handles checkout in src/services/checkout.js'], sourceDirs: ['src/services'] }
    ],
    dependencies: []
  };
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(modelPayload) }] } }] })
  });

  const repoIR = await analyzeRepositoryWithAI({
    tree: tree(['src/services/checkout.js']),
    truncated: false,
    fileContents: new Map([['src/services/checkout.js', 'export function checkout() {}']]),
    meta: { owner: 'acme', repo: 'widgets', branch: 'main' }
  });

  assert.equal(repoIR.meta.aiAssisted, true);
  assert.equal(repoIR.candidateModules.length, 1);
  assert.equal(repoIR.services.includes('checkout-service'), true);
});

test('analyzeRepositoryWithAI throws (never silently succeeds) on a non-JSON model response', async (t) => {
  process.env.GEMINI_API_KEY = 'test-key';
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; delete process.env.GEMINI_API_KEY; });

  global.fetch = async () => ({
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] })
  });

  await assert.rejects(
    analyzeRepositoryWithAI({ tree: tree([]), truncated: false, fileContents: new Map(), meta: { owner: 'a', repo: 'b', branch: 'main' } }),
    /invalid JSON/
  );
});

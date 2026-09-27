import { defineSecret } from 'firebase-functions/params';

/**
 * AI-assisted RepoIR extraction. Reuses the same GEMINI_API_KEY secret as functions/ai.js's
 * aiGateway — the model reads the file tree plus a broad sample of source excerpts and proposes
 * the same RepoIR shape the deterministic analyzer.js produces, so graphir.js and everything
 * downstream (import preview, project creation) needs no changes to consume either source.
 * Callers should treat any error here as "fall back to analyzeRepository()" — never as fatal.
 */
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
const MODEL = 'gemini-2.5-flash';
const MAX_TREE_LINES = 3000;
const MAX_PROMPT_CONTENT_BYTES = 700_000;

export const AI_ANALYZER_SECRETS = [GEMINI_API_KEY];

function getSecret(secret, envKey) {
  try { const val = secret.value(); if (val) return val; } catch (_) { /* not bound in this env */ }
  return process.env[envKey] || '';
}

const SYSTEM_PROMPT = `You analyze a software repository's file tree and source excerpts to produce a structured architecture map for FlowBlocks, a visual systems tool. Group related files into meaningful architectural blocks — a block represents a cohesive service, a route/API layer, a UI component group, a data store, a background job/worker, or an external integration. Never propose one block per file. Never propose the whole repository as one block. Base every block and relationship ONLY on the file tree and excerpts given — never invent a path or dependency that isn't shown.

Respond with ONLY valid JSON, no commentary, matching exactly this shape:
{
  "candidateModules": [
    { "id": "kebab-case-unique-id", "label": "Short human label", "category": "components|services|routes|dataStores|externalServices|support", "confidence": 0.0-1.0, "evidence": ["short factual reason citing a real path or dependency"], "sourceDirs": ["real directory path(s) from the file tree that this block represents"] }
  ],
  "dependencies": [
    { "source": "candidateModule id", "target": "candidateModule id", "weight": 1 }
  ]
}

Aim for 8-20 top-level blocks. Merge fine-grained directories that clearly form one unit; split apart directories that clearly hold unrelated concerns.`;

export function buildPrompt({ tree, fileContents, meta }) {
  const treeLines = tree.map((e) => e.path).slice(0, MAX_TREE_LINES);
  let prompt = `Repository: ${meta.owner}/${meta.repo}@${meta.branch}\n\nFILE TREE (${tree.length} files${tree.length > MAX_TREE_LINES ? `, showing first ${MAX_TREE_LINES}` : ''}):\n${treeLines.join('\n')}\n\nFILE EXCERPTS:\n`;
  let used = Buffer.byteLength(prompt, 'utf8');
  for (const [path, content] of fileContents) {
    const block = `\n--- ${path} ---\n${content}\n`;
    const size = Buffer.byteLength(block, 'utf8');
    if (used + size > MAX_PROMPT_CONTENT_BYTES) continue;
    prompt += block;
    used += size;
  }
  return prompt;
}

const ALLOWED_CATEGORIES = new Set(['components', 'services', 'routes', 'dataStores', 'externalServices', 'support']);

/** Validates and cleans a parsed AI response against real repository paths, dropping anything
 * malformed or fabricated rather than trusting the model output as-is. */
export function sanitizeResult(parsed, tree) {
  const paths = tree.map((e) => e.path);
  if (!parsed || !Array.isArray(parsed.candidateModules)) throw new Error('AI response missing candidateModules.');
  const ids = new Set();
  const candidateModules = [];
  for (const c of parsed.candidateModules) {
    if (!c || typeof c.id !== 'string' || typeof c.label !== 'string' || !ALLOWED_CATEGORIES.has(c.category)) continue;
    if (ids.has(c.id)) continue;
    ids.add(c.id);
    const sourceDirs = Array.isArray(c.sourceDirs)
      ? c.sourceDirs.filter((d) => typeof d === 'string' && paths.some((p) => p === d || p.startsWith(`${d}/`)))
      : [];
    const confidence = Math.max(0, Math.min(1, Number(c.confidence)) || 0.5);
    candidateModules.push({
      id: c.id, label: c.label.slice(0, 80), category: c.category, confidence,
      evidence: Array.isArray(c.evidence) ? c.evidence.filter((e) => typeof e === 'string').slice(0, 10) : [],
      sourceDirs, includeByDefault: confidence >= 0.25
    });
  }
  if (!candidateModules.length) throw new Error('AI response produced no valid candidate modules.');
  const dependencies = Array.isArray(parsed.dependencies)
    ? parsed.dependencies
        .filter((e) => e && ids.has(e.source) && ids.has(e.target) && e.source !== e.target)
        .map((e) => ({ id: `edge:${e.source}->${e.target}`, source: e.source, target: e.target, weight: Math.max(1, Number(e.weight) || 1) }))
    : [];
  return { candidateModules, dependencies };
}

export async function analyzeRepositoryWithAI({ tree, truncated, fileContents, meta }) {
  const key = getSecret(GEMINI_API_KEY, 'GEMINI_API_KEY');
  if (!key) throw new Error('AI analysis is not configured on the server yet.');

  const prompt = buildPrompt({ tree, fileContents, meta });
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
      })
    }
  );
  if (!res.ok) {
    let detail = ''; try { const j = await res.json(); detail = j.error?.message || ''; } catch (_) { /* no body */ }
    throw new Error(`AI request failed${detail ? `: ${detail}` : '.'}`);
  }
  const json = await res.json();
  let text = '';
  try { text = (json.candidates[0].content.parts || []).map((p) => p.text || '').join(''); } catch (_) { /* empty */ }
  if (!text) throw new Error('AI returned an empty response.');

  let parsed;
  try { parsed = JSON.parse(text); } catch (_) { throw new Error('AI returned invalid JSON.'); }
  const sanitized = sanitizeResult(parsed, tree);
  const byCategory = (cat) => sanitized.candidateModules.filter((c) => c.category === cat).map((c) => c.id);

  return {
    meta: { fileCount: tree.length, truncated: !!truncated, analysisTruncated: fileContents.size < tree.length, aiAssisted: true },
    directories: [...new Set(sanitized.candidateModules.flatMap((c) => c.sourceDirs))],
    files: tree.map((e) => e.path),
    components: byCategory('components'), services: byCategory('services'), routes: byCategory('routes'),
    dataStores: byCategory('dataStores'), externalServices: byCategory('externalServices'),
    dependencies: sanitized.dependencies, candidateModules: sanitized.candidateModules, groups: []
  };
}

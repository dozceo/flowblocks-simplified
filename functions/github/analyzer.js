/**
 * Deterministic, rule-based RepoIR extraction — no AI, no network. A pure function of a file
 * tree (paths + sizes) and a small set of already-fetched file contents, so it's directly
 * unit-testable with plain fixtures (see analyzer.test.mjs). One classified directory produces
 * one candidate module — never one file per block.
 */

const NOISE_DIRS = new Set(['node_modules', 'dist', 'build', '.git', 'vendor', 'coverage', '.next', '.cache']);
const TEST_DIR_RE = /^(test|tests|__tests__|spec|e2e)$/i;
const EXCLUDED_TOP = new Set(['public', 'static', 'assets']);

const DIR_CATEGORY_TABLE = [
  [/^services?$/i, 'services'],
  [/^(api|routes?|controllers?|handlers?|middleware)$/i, 'routes'],
  [/^(components?|views?|pages?|screens?)$/i, 'components'],
  [/^(models?|entities|schemas?)$/i, 'components'],
  [/^(db|database|migrations?|prisma|drizzle)$/i, 'dataStores'],
  [/^(functions|workers?|jobs?|cron)$/i, 'services'],
  [/^(lib|utils?|helpers?|shared|common)$/i, 'support']
];

const DEP_TABLES = {
  services: ['express', 'fastify', 'koa', '@nestjs/core'],
  components: ['react', 'vue', 'next', 'svelte', '@angular/core'],
  dataStores: ['pg', 'mysql2', 'mongoose', 'sequelize', 'prisma', 'typeorm', 'redis', 'ioredis'],
  externalServices: ['stripe', 'twilio', '@sendgrid/mail', 'aws-sdk', 'firebase-admin', 'openai', '@anthropic-ai/sdk']
};

const FRIENDLY_SERVICE_NAMES = {
  stripe: 'Stripe', twilio: 'Twilio', '@sendgrid/mail': 'SendGrid', 'aws-sdk': 'AWS',
  'firebase-admin': 'Firebase', openai: 'OpenAI', '@anthropic-ai/sdk': 'Anthropic'
};

const FRAMEWORK_CONFIG_OVERRIDES = [
  [/^next\.config\.[cm]?[jt]s$/i, { dirs: ['pages', 'app'], category: 'routes' }],
  [/^vite\.config\.[cm]?[jt]s$/i, { dirs: ['src'], category: 'components' }]
];

export const SAMPLE_FILES_PER_DIR = 3;
const MAX_EDGES = 300;
const WORK_BUDGET = 500;

function topDir(path) { const i = path.indexOf('/'); return i === -1 ? null : path.slice(0, i); }
function secondDir(path) { const parts = path.split('/'); return parts.length > 2 ? parts[1] : null; }
function baseName(path) { return path.split('/').pop(); }
function classifyDirName(name) {
  for (const [re, category] of DIR_CATEGORY_TABLE) if (re.test(name)) return category;
  return null;
}
function safeParseJson(text) { try { return JSON.parse(text); } catch (_) { return null; } }

/** Groups tree paths into candidate directories (skipping noise/build output and test
 * directories) and classifies each by name. Exported so callers can decide which files to fetch
 * (sample files per candidate directory) before running full analysis. */
export function groupCandidateDirectories(tree) {
  const dirFiles = new Map();
  for (const entry of tree) {
    const top = topDir(entry.path);
    if (!top || NOISE_DIRS.has(top) || EXCLUDED_TOP.has(top) || TEST_DIR_RE.test(top)) continue;
    const second = secondDir(entry.path);
    if (second && TEST_DIR_RE.test(second)) continue;
    let dirKey = top;
    if (second && classifyDirName(second)) dirKey = `${top}/${second}`;
    if (!dirFiles.has(dirKey)) dirFiles.set(dirKey, { files: [], category: classifyDirName(dirKey.split('/').pop()) });
    dirFiles.get(dirKey).files.push(entry.path);
  }
  return dirFiles;
}

/** Deterministic file picks per candidate directory: entry-point-looking files first, then the
 * rest alphabetically, capped at `limit` — keeps import-graph sampling cheap and reproducible. */
export function pickSampleFiles(files, limit = SAMPLE_FILES_PER_DIR) {
  const priorityRe = /(^|\/)(index|main|app|server)\.(js|jsx|ts|tsx|py)$/i;
  const priority = files.filter((f) => priorityRe.test(f));
  const rest = files.filter((f) => !priorityRe.test(f)).sort();
  return [...priority, ...rest].slice(0, limit);
}

const IMPORT_RE = /(?:import\s+[\s\S]*?\s+from\s+|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g;
const PY_IMPORT_RE = /^\s*(?:from\s+([.\w]+)\s+import|import\s+([.\w]+))/gm;

function extractImports(content) {
  const results = new Set();
  let m;
  IMPORT_RE.lastIndex = 0;
  while ((m = IMPORT_RE.exec(content))) results.add(m[1]);
  PY_IMPORT_RE.lastIndex = 0;
  while ((m = PY_IMPORT_RE.exec(content))) results.add(m[1] || m[2]);
  return [...results];
}

function resolveRelativeDir(fromPath, importPath) {
  const stack = fromPath.split('/').slice(0, -1);
  for (const part of importPath.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') stack.pop(); else stack.push(part);
  }
  stack.pop(); // drop the imported file's own basename, keep its containing directory
  return stack.join('/');
}

function recordEdge(edges, source, target) {
  const existing = edges.find((e) => e.source === source && e.target === target);
  if (existing) existing.weight += 1; else edges.push({ source, target, weight: 1 });
}

function humanizeLabel(label) {
  return label.split('/').pop().replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Full RepoIR extraction. `fileContents` only needs whatever the caller already fetched (root
 * package.json, framework configs, and up to SAMPLE_FILES_PER_DIR per candidate directory) —
 * anything missing is simply skipped. This module never fetches anything itself.
 */
export function analyzeRepository({ tree = [], truncated = false, fileContents = new Map() }) {
  const meta = { fileCount: tree.length, truncated: !!truncated, analysisTruncated: false };
  let workUnits = tree.length;
  if (workUnits >= WORK_BUDGET) meta.analysisTruncated = true;

  const dirFiles = groupCandidateDirectories(tree);
  const candidates = new Map();

  function ensureCandidate(id, label, category, sourceDirs) {
    if (!candidates.has(id)) candidates.set(id, { id, label, category, evidence: [], confidence: 0, sourceDirs: sourceDirs ? [...sourceDirs] : [] });
    return candidates.get(id);
  }
  function boost(candidate, amount, evidence) {
    candidate.confidence = Math.min(1, candidate.confidence + amount);
    if (evidence) candidate.evidence.push(evidence);
  }

  for (const [dirKey, info] of dirFiles) {
    if (!info.category) continue; // unclassified directories stay visible only in the file tree
    const c = ensureCandidate(`dir:${dirKey}`, dirKey, info.category, [dirKey]);
    c.files = info.files;
    boost(c, info.category === 'support' ? 0.2 : 0.5, `${info.files.length} file${info.files.length === 1 ? '' : 's'} under ${dirKey}/`);
  }

  const rootPkg = safeParseJson(fileContents.get('package.json') || '');
  const depNames = rootPkg ? Object.keys({ ...(rootPkg.dependencies || {}), ...(rootPkg.devDependencies || {}) }) : [];

  for (const [category, knownDeps] of Object.entries(DEP_TABLES)) {
    for (const dep of knownDeps) {
      if (!depNames.includes(dep)) continue;
      if (category === 'dataStores' || category === 'externalServices') {
        const label = category === 'dataStores' ? 'Database' : (FRIENDLY_SERVICE_NAMES[dep] || dep);
        boost(ensureCandidate(`dep:${dep.replace(/[^\w]/g, '_')}`, label, category), 0.5, `package.json dependency: ${dep}`);
      } else {
        for (const c of candidates.values()) if (c.category === category) boost(c, 0.2, `package.json dependency: ${dep}`);
      }
    }
  }

  for (const [re, override] of FRAMEWORK_CONFIG_OVERRIDES) {
    if (!tree.some((e) => re.test(baseName(e.path)))) continue;
    for (const c of candidates.values()) {
      if (override.dirs.some((d) => c.sourceDirs.some((sd) => sd === d || sd.startsWith(`${d}/`)))) {
        c.category = override.category;
        boost(c, 0.3, `framework config override → ${override.category}`);
      }
    }
  }

  const workspaceGlobs = rootPkg?.workspaces ? (Array.isArray(rootPkg.workspaces) ? rootPkg.workspaces : rootPkg.workspaces.packages || []) : [];
  const isMonorepo = workspaceGlobs.length > 0 || tree.some((e) => /^(pnpm-workspace\.yaml|turbo\.json|nx\.json)$/.test(baseName(e.path)));
  const groups = [];
  if (isMonorepo) {
    const pkgDirs = tree
      .filter((e) => baseName(e.path) === 'package.json' && e.path !== 'package.json')
      .map((e) => e.path.slice(0, -'/package.json'.length));
    for (const pkgDir of pkgDirs) {
      const memberIds = [...candidates.values()].filter((c) => c.sourceDirs.some((d) => d === pkgDir || d.startsWith(`${pkgDir}/`))).map((c) => c.id);
      if (memberIds.length) groups.push({ id: `group:${pkgDir}`, label: pkgDir, memberIds });
    }
  }

  const dependencyEdges = [];
  if (!meta.analysisTruncated) {
    outer:
    for (const c of candidates.values()) {
      if (!c.files) continue;
      for (const path of pickSampleFiles(c.files)) {
        const content = fileContents.get(path);
        if (!content) continue;
        workUnits++;
        if (workUnits >= WORK_BUDGET) { meta.analysisTruncated = true; break outer; }
        for (const importPath of extractImports(content)) {
          if (!importPath.startsWith('.')) {
            if (DEP_TABLES.externalServices.includes(importPath) || DEP_TABLES.dataStores.includes(importPath)) {
              boost(c, 0.05, `import scan: ${path} → ${importPath}`);
            }
            continue;
          }
          const resolvedDir = resolveRelativeDir(path, importPath);
          const target = [...candidates.values()].find((other) => other.id !== c.id && other.sourceDirs.some((d) => resolvedDir === d || resolvedDir.startsWith(`${d}/`)));
          if (target) recordEdge(dependencyEdges, c.id, target.id);
        }
      }
    }
  }
  dependencyEdges.sort((a, b) => b.weight - a.weight);
  for (const edge of dependencyEdges) {
    const source = candidates.get(edge.source), target = candidates.get(edge.target);
    if (source) boost(source, 0.1);
    if (target) boost(target, 0.1);
  }

  const candidateModules = [...candidates.values()]
    .map((c) => ({
      id: c.id, label: humanizeLabel(c.label), category: c.category,
      confidence: Math.round(c.confidence * 100) / 100, evidence: c.evidence,
      sourceDirs: c.sourceDirs, includeByDefault: c.confidence >= 0.25
    }))
    .sort((a, b) => b.confidence - a.confidence);

  const byCategory = (cat) => candidateModules.filter((c) => c.category === cat).map((c) => c.id);

  return {
    meta,
    directories: [...dirFiles.keys()],
    files: tree.map((e) => e.path),
    components: byCategory('components'),
    services: byCategory('services'),
    routes: byCategory('routes'),
    dataStores: byCategory('dataStores'),
    externalServices: byCategory('externalServices'),
    dependencies: dependencyEdges.slice(0, MAX_EDGES).map((e) => ({ id: `edge:${e.source}->${e.target}`, source: e.source, target: e.target, weight: e.weight })),
    candidateModules,
    groups
  };
}

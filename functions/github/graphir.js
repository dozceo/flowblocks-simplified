/**
 * Pure RepoIR → FlowBlocks GraphIR-fragment converter. Node/edge shapes match the schema the
 * legacy editor already reads (src/services/projectState.js / FB.makeNode / FB.makeEdge) exactly,
 * so the result can go straight into a project's `graph.nodes`/`graph.edges` with no adapter.
 */

const CATEGORY_TYPE = {
  components: 'Component', services: 'Service', routes: 'Route/API',
  dataStores: 'Data store', externalServices: 'External service', support: 'Support'
};

// Left-to-right reading order matching board.direction:'LR': data/external on the left,
// services in the middle, routes/components on the right.
const CATEGORY_COLUMN = { dataStores: 0, externalServices: 0, services: 1, support: 1, routes: 2, components: 2 };
const COLUMN_X = [0, 320, 640];
const ROW_HEIGHT = 140;

function githubBlobUrl(owner, repo, sha, path) {
  if (!owner || !repo || !sha || !path) return '';
  return `https://github.com/${owner}/${repo}/blob/${sha}/${path}`;
}

/** Converts every candidate (included or not) to a node, plus a `defaultInclude` map — the
 * caller (import preview) filters client-side rather than this being re-run per selection. */
export function repoIRToGraphIR(repoIR, { owner, repo, sha } = {}) {
  const columnCounts = [0, 0, 0];
  const nodes = repoIR.candidateModules.map((c) => {
    const column = CATEGORY_COLUMN[c.category] ?? 1;
    const row = columnCounts[column]++;
    return {
      id: c.id, mermaidId: '', label: c.label, shape: 'rect',
      type: CATEGORY_TYPE[c.category] || '', status: '',
      description: c.evidence.join('; '), tags: ['github-import'], owner: '',
      x: COLUMN_X[column], y: row * ROW_HEIGHT, scale: 1.0, parent: null,
      classes: [], style: '',
      repoSources: (c.sourceDirs || []).map((path) => ({ path, url: githubBlobUrl(owner, repo, sha, path) }))
    };
  });

  const edges = repoIR.dependencies.map((e) => ({
    id: e.id, source: e.source, target: e.target, label: '', relationshipType: 'imports',
    description: `${e.weight}× import reference`, stroke: 'solid', head: 'arrow', bidir: false, arrowStyle: 'auto'
  }));

  const groups = (repoIR.groups || []).map((g) => ({ id: g.id, label: g.label, memberIds: g.memberIds }));

  const defaultInclude = {};
  for (const c of repoIR.candidateModules) defaultInclude[c.id] = c.includeByDefault;

  return { nodes, edges, groups, modules: [], defaultInclude };
}

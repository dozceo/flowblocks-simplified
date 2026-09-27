export function persistedProjectState(record = {}) {
  const graph = record.graph || {};
  return {
    project: graph.project || { id: record.id || null, name: record.name || 'Untitled project' },
    nodes: graph.nodes || [],
    edges: graph.edges || [],
    groups: graph.groups || [],
    modules: graph.modules || [],
    notes: graph.notes || [],
    versions: record.versions || [],
    canvas: { board: graph.board || { direction: 'LR' }, metadata: graph.metadata || {}, viewports: record.viewports || {} }
  };
}

export function workspaceState() {
  return { selectedNodes: [], selectedEdges: [], activeModuleId: null, mode: 'live', sideTab: 'structure', sidebarOpen: true, inspectorOpen: true, loading: false, error: null };
}

export function createProjectRecord(id, name) {
  const now = Date.now();
  return {
    id, name, updatedAt: now, versions: [], headVersionId: null, viewports: {}, memoryVersions: [],
    graph: {
      project: { id, name, createdAt: now, updatedAt: now },
      board: { direction: 'LR', arrowStyle: 'curved' },
      nodes: [], edges: [], groups: [], modules: [], notes: [],
      metadata: { classDefs: {}, unsupported: [], schema: 2 }
    }
  };
}

/** Plain integer counts Firestore rules use to enforce plan limits without parsing the opaque
 * serializedState JSON blob. Named versions only — automatic snapshots are separately capped at
 * 25 and pruned client-side, so they never count toward the Free named-version limit. */
export function projectCounts(record) {
  const graph = record.graph || {};
  const nodes = graph.nodes || [];
  const edges = graph.edges || [];
  const versions = record.versions || [];
  return {
    nodeCount: nodes.length,
    nodeEdgeCount: nodes.length + edges.length,
    versionCount: versions.filter((v) => !v.auto).length
  };
}

export function renameProjectRecord(record, name) {
  const next = structuredClone(record);
  next.name = name;
  next.updatedAt = Date.now();
  next.graph.project.name = name;
  next.graph.project.updatedAt = next.updatedAt;
  return next;
}

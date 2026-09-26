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

export function renameProjectRecord(record, name) {
  const next = structuredClone(record);
  next.name = name;
  next.updatedAt = Date.now();
  next.graph.project.name = name;
  next.graph.project.updatedAt = next.updatedAt;
  return next;
}

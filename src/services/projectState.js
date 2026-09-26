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

import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from '../../components/ui/Button.jsx';
import { useAuth } from '../../features/auth/AuthContext.jsx';
import { createProject } from '../../services/projectService.js';

const CATEGORY_LABELS = {
  components: 'Components', services: 'Services', routes: 'Routes / API',
  dataStores: 'Data stores', externalServices: 'External services', support: 'Support'
};
const CATEGORY_ORDER = ['routes', 'components', 'services', 'dataStores', 'externalServices', 'support'];

export default function ImportPreview({ installationId, repo, branch, result, onCancel, onCreated }) {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const { repoIR, graphIR, defaultInclude, meta } = result;
  const [includeMap, setIncludeMap] = useState(() => ({ ...defaultInclude }));
  const [overrides, setOverrides] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const grouped = useMemo(() => {
    const byCategory = new Map();
    for (const c of repoIR.candidateModules) {
      if (!byCategory.has(c.category)) byCategory.set(c.category, []);
      byCategory.get(c.category).push(c);
    }
    return CATEGORY_ORDER.filter((cat) => byCategory.has(cat)).map((cat) => ({ category: cat, items: byCategory.get(cat) }));
  }, [repoIR.candidateModules]);

  const finalNodes = useMemo(() => {
    return graphIR.nodes
      .filter((n) => includeMap[n.id])
      .map((n) => ({ ...n, label: overrides[n.id]?.label ?? n.label, type: overrides[n.id]?.type ?? n.type }));
  }, [graphIR.nodes, includeMap, overrides]);

  const finalNodeIds = useMemo(() => new Set(finalNodes.map((n) => n.id)), [finalNodes]);
  const finalEdges = useMemo(() => graphIR.edges.filter((e) => finalNodeIds.has(e.source) && finalNodeIds.has(e.target)), [graphIR.edges, finalNodeIds]);
  const finalGroups = useMemo(
    () => (graphIR.groups || []).map((g) => ({ ...g, memberIds: g.memberIds.filter((id) => finalNodeIds.has(id)) })).filter((g) => g.memberIds.length),
    [graphIR.groups, finalNodeIds]
  );

  function toggle(id) { setIncludeMap((m) => ({ ...m, [id]: !m[id] })); }
  function rename(id, label) { setOverrides((o) => ({ ...o, [id]: { ...o[id], label } })); }
  function retype(id, type) { setOverrides((o) => ({ ...o, [id]: { ...o[id], type } })); }

  async function createFromImport() {
    setBusy(true); setError('');
    try {
      const now = Date.now();
      const name = `${repo.name} (GitHub)`;
      const graph = {
        project: { id: null, name, createdAt: now, updatedAt: now },
        board: { direction: 'LR', arrowStyle: 'curved' },
        nodes: finalNodes, edges: finalEdges, groups: finalGroups, modules: [], notes: [],
        metadata: {
          classDefs: {}, unsupported: [], schema: 2,
          github: { owner: repo.owner, repo: repo.name, branch, installationId, lastAnalyzedSha: meta.sha, lastAnalyzedAt: meta.generatedAt }
        }
      };
      const sourceRecord = { name, graph, versions: [], headVersionId: null, viewports: {} };
      const project = await createProject(user.uid, profile.personalWorkspaceId, name, sourceRecord);
      onCreated?.();
      navigate(`/app/${encodeURIComponent(project.id)}`);
    } catch (err) {
      setError(err.message || 'Could not create the project.');
      setBusy(false);
    }
  }

  const largeRepo = repoIR.meta.truncated || repoIR.meta.analysisTruncated;

  return <div className="gh-step gh-preview">
    <div className="gh-step-head">
      <Button type="button" variant="plain" size="sm" onClick={onCancel} disabled={busy}>Cancel</Button>
      <h2>GitHub · {repo.owner}/{repo.name} · {branch} · commit {String(meta.sha || '').slice(0, 7)}</h2>
    </div>
    {largeRepo && <p className="notice">Large repository detected. Analysis covers the highest-signal files first — some structure may be simplified.</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    <div className="gh-preview-panes">
      <div className="gh-preview-pane">
        <h3>Detected structure</h3>
        {grouped.map(({ category, items }) => (
          <div key={category} className="gh-category">
            <div className="group-h-plain">{CATEGORY_LABELS[category] || category}</div>
            {items.map((c) => (
              <label key={c.id} className="gh-candidate-row">
                <input type="checkbox" checked={!!includeMap[c.id]} onChange={() => toggle(c.id)} />
                <div>
                  <div className="gh-candidate-label">{overrides[c.id]?.label ?? c.label} <span className="gh-confidence">{Math.round(c.confidence * 100)}%</span></div>
                  <div className="gh-candidate-evidence">{c.evidence.join(', ')}</div>
                </div>
              </label>
            ))}
          </div>
        ))}
      </div>
      <div className="gh-preview-pane">
        <h3>Proposed FlowBlocks architecture</h3>
        <p className="gh-preview-counts">{finalNodes.length} blocks, {finalEdges.length} relationships, {finalGroups.length} modules</p>
        <ul className="gh-final-list">
          {finalNodes.map((n) => (
            <li key={n.id} className="gh-final-row">
              <input className="field" value={overrides[n.id]?.label ?? n.label} onChange={(e) => rename(n.id, e.target.value)} />
              <input className="field gh-final-type" value={overrides[n.id]?.type ?? n.type} onChange={(e) => retype(n.id, e.target.value)} />
            </li>
          ))}
        </ul>
      </div>
    </div>
    <div className="gh-step-actions">
      <Button type="button" onClick={onCancel} disabled={busy}>Cancel</Button>
      <Button type="button" variant="primary" onClick={createFromImport} loading={busy} disabled={!finalNodes.length}>Create FlowBlocks Project</Button>
    </div>
  </div>;
}

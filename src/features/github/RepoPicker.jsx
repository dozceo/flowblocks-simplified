import React, { useEffect, useMemo, useState } from 'react';
import Button from '../../components/ui/Button.jsx';
import { LoadingRow } from '../../components/ui/Spinner.jsx';
import { listRepositories } from '../../services/githubService.js';

function timeAgo(iso) {
  if (!iso) return '';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'Just now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export default function RepoPicker({ installationId, onSelect, onBack }) {
  const [repos, setRepos] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    listRepositories(installationId)
      .then((res) => { if (active) setRepos(res.repositories); })
      .catch((err) => { if (active) setError(err.message || 'Could not load repositories.'); });
    return () => { active = false; };
  }, [installationId]);

  const filtered = useMemo(() => {
    if (!repos) return [];
    const q = search.trim().toLowerCase();
    if (!q) return repos;
    return repos.filter((r) => r.fullName.toLowerCase().includes(q));
  }, [repos, search]);

  return <div className="gh-step">
    <div className="gh-step-head">
      <Button type="button" variant="plain" size="sm" onClick={onBack}>← Back</Button>
      <h2>Choose a repository</h2>
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}
    {!error && <input className="field gh-search" placeholder="Search repositories…" value={search} onChange={(e) => setSearch(e.target.value)} />}
    {!repos && !error && <LoadingRow>Loading repositories…</LoadingRow>}
    {repos && !repos.length && (
      <p className="empty-hint">No repositories are accessible to this installation. <a href="https://github.com/settings/installations" target="_blank" rel="noopener noreferrer">Manage access on GitHub</a>.</p>
    )}
    {repos && repos.length > 0 && !filtered.length && <p className="empty-hint">No repositories match "{search}".</p>}
    <ul className="gh-repo-list">
      {filtered.map((r) => (
        <li key={r.id}>
          <button type="button" className="gh-repo-row" onClick={() => onSelect(r)}>
            <div className="gh-repo-name">
              <b>{r.fullName}</b>
              {r.private && <span className="gh-badge">Private</span>}
            </div>
            <div className="gh-repo-meta">{r.language || 'Unknown language'} · Updated {timeAgo(r.updatedAt)}</div>
          </button>
        </li>
      ))}
    </ul>
  </div>;
}

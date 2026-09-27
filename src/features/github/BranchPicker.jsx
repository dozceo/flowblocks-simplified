import React, { useEffect, useState } from 'react';
import Button from '../../components/ui/Button.jsx';
import { LoadingRow } from '../../components/ui/Spinner.jsx';
import { listBranches } from '../../services/githubService.js';

export default function BranchPicker({ installationId, repo, onSelect, onBack }) {
  const [branches, setBranches] = useState(null);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    listBranches(installationId, repo.owner, repo.name)
      .then((res) => {
        if (!active) return;
        setBranches(res.branches);
        setSelected(res.defaultBranch);
      })
      .catch((err) => { if (active) setError(err.message || 'Could not load branches.'); });
    return () => { active = false; };
  }, [installationId, repo.owner, repo.name]);

  return <div className="gh-step">
    <div className="gh-step-head">
      <Button type="button" variant="plain" size="sm" onClick={onBack}>← Back</Button>
      <h2>{repo.fullName}</h2>
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}
    {!branches && !error && <LoadingRow>Loading branches…</LoadingRow>}
    {branches && (
      <>
        <label className="gh-branch-label">
          Branch
          <select className="field" value={selected || ''} onChange={(e) => setSelected(e.target.value)}>
            {branches.map((b) => <option key={b.name} value={b.name}>{b.name}{b.isDefault ? ' (default)' : ''}</option>)}
          </select>
        </label>
        <div className="gh-step-actions">
          <Button type="button" variant="primary" onClick={() => onSelect(selected)} disabled={!selected}>Analyze repository</Button>
        </div>
      </>
    )}
  </div>;
}

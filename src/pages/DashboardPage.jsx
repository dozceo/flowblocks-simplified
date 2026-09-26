import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { canCreateProject } from '../features/entitlements.js';
import { createProject, deleteProject, duplicateProject, listProjects, renameProject, syncPendingProjects } from '../services/projectService.js';

function updatedLabel(value) {
  if (!value) return 'Recently';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(value);
}

export default function DashboardPage() {
  const { user, profile, logout } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [draftName, setDraftName] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const workspaceId = profile.personalWorkspaceId;

  const refresh = useCallback(async () => {
    try { setProjects(await listProjects(user.uid, workspaceId)); setError(''); }
    catch (err) { setError(err.message || 'Could not load projects.'); }
    finally { setLoading(false); }
  }, [user.uid, workspaceId]);

  useEffect(() => {
    refresh();
    syncPendingProjects(user.uid).then(refresh).catch(() => {});
  }, [refresh, user.uid]);
  useEffect(() => {
    async function online() { await syncPendingProjects(user.uid); await refresh(); }
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [user.uid, refresh]);

  async function perform(action) {
    setBusy(true); setError(''); setNotice('');
    try { return await action(); }
    catch (err) { setError(err.message || 'Could not complete that action.'); return null; }
    finally { setBusy(false); await refresh(); }
  }

  async function addProject() {
    if (!canCreateProject(profile.plan, projects.length)) { setError('Your plan has reached its project limit.'); return; }
    const project = await perform(() => createProject(user.uid, workspaceId));
    if (project) navigate(`/app/${encodeURIComponent(project.id)}`);
  }
  async function rename(project, name) {
    name = name.trim();
    if (!name || name === project.name) return;
    const result = await perform(() => renameProject(project, name));
    if (result?.status === 'conflict') setError(result.error.message);
    if (result?.status === 'error') setError(result.error.message);
    if (result?.status === 'local') setNotice('Rename saved locally. Cloud sync is pending.');
    setEditingId(null);
  }
  async function duplicate(project) {
    const copy = await perform(() => duplicateProject(project, user.uid, workspaceId));
    if (copy?.pending) setNotice('Copy saved locally. Cloud sync is pending.');
  }
  async function remove(project) {
    const result = await perform(() => deleteProject(project));
    if (result?.status === 'conflict') setError(result.error.message);
    if (result?.status === 'error') setError(result.error.message);
    if (result?.status === 'local') setNotice('Delete queued locally. It will sync when the network returns.');
    setDeletingId(null);
  }

  return <main className="dashboard">
    <header className="dashboard-header"><Link className="brand" to="/">FlowBlocks</Link><div><span>{user.displayName || user.email}</span><Link to="/billing">Billing</Link><Link to="/settings">Settings</Link><button onClick={() => logout()} disabled={busy}>Log out</button></div></header>
    <div className="dashboard-content"><div className="dashboard-title"><div><h1>Projects</h1><p>Your personal workspace · {profile.plan?.toUpperCase() || 'FREE'}</p></div><button className="primary" onClick={addProject} disabled={busy}>New project</button></div>
      {error && <p className="notice error" role="alert">{error}</p>}{notice && <p className="notice" role="status">{notice}</p>}
      {loading ? <p role="status">Loading projects…</p> : projects.length === 0 ? <div className="empty-dashboard"><h2>Start your first project</h2><p>Create a map, paste Mermaid, or build from a blank canvas.</p><button onClick={addProject} disabled={busy}>Create project</button></div> : <div className="project-list">
        {projects.map((project) => <article className="project-row" key={project.id}>
          <div>{editingId === project.id ? <form className="rename-form" onSubmit={(event) => { event.preventDefault(); rename(project, draftName); }}><label>Project name<input autoFocus maxLength={160} value={draftName} onChange={(event) => setDraftName(event.target.value)} /></label><button type="submit" disabled={busy || !draftName.trim()}>Save</button><button type="button" onClick={() => setEditingId(null)}>Cancel</button></form> : <Link className="project-name" to={`/app/${encodeURIComponent(project.id)}`}>{project.name}</Link>}<p>Updated {updatedLabel(project.updatedAtMs)}{project.pending && ' · Local changes pending sync'}</p></div>
          <div className="project-actions"><button onClick={() => { setEditingId(project.id); setDraftName(project.name); }} disabled={busy}>Rename</button><button onClick={() => duplicate(project)} disabled={busy}>Duplicate</button><button onClick={() => setDeletingId(project.id)} disabled={busy}>Delete</button></div>
        </article>)}
      </div>}
    </div>
    {deletingId && <div className="modal-backdrop" role="presentation"><div className="confirm-card" role="dialog" aria-modal="true" aria-labelledby="delete-title"><h2 id="delete-title">Delete project?</h2><p>This removes the project and its versions from your workspace.</p><div><button onClick={() => setDeletingId(null)}>Cancel</button><button className="danger" onClick={() => remove(projects.find((p) => p.id === deletingId))} disabled={busy}>Delete project</button></div></div></div>}
  </main>;
}

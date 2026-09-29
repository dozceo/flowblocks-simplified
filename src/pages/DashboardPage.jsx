import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { canCreateProject, entitlementsFor } from '../features/entitlements.js';
import { ProjectLimitError, createProject, deleteProject, duplicateProject, listProjects, renameProject, syncPendingProjects } from '../services/projectService.js';
import Button from '../components/ui/Button.jsx';
import UpgradeSheet from '../components/UpgradeSheet.jsx';
import { preloadEditorPage } from '../app/routes.js';
import { useFocusTrap } from '../components/ui/useFocusTrap.js';
import { track } from '../services/telemetry.js';
import GitHubConnectCard from '../features/github/GitHubConnectCard.jsx';
import PasteMermaidCard from '../features/github/PasteMermaidCard.jsx';

const GITHUB_CALLBACK_NOTICES = {
  connected: { kind: 'notice', text: 'GitHub connected.' },
  cancelled: { kind: 'notice', text: 'GitHub connection cancelled.' },
  pending: { kind: 'notice', text: 'Waiting on GitHub organization approval.' },
  error: { kind: 'error', text: 'Could not connect GitHub. Try again.' },
  claimed: { kind: 'error', text: 'That GitHub installation is already connected to another FlowBlocks account. Disconnect it there first.' },
  unverified: { kind: 'error', text: 'Couldn’t confirm that GitHub installation came from this sign-in. Start again with “Clone repo” and finish the install on GitHub.' }
};

const timeAgo = (ts) => {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'Just now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(ts).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};

function parseGraph(project) {
  try { return JSON.parse(project.serializedState)?.graph || null; } catch (_) { return null; }
}

function ProjectThumb({ graph }) {
  const nodes = (graph?.nodes || []).filter((n) => !n.parent && Number.isFinite(n.x) && Number.isFinite(n.y));
  if (!nodes.length) {
    return <svg viewBox="0 0 200 110"><rect x="80" y="45" width="40" height="20" rx="5" fill="none" stroke="var(--label-4)" strokeDasharray="3 3" /></svg>;
  }
  const x1 = Math.min(...nodes.map((n) => n.x)) - 90, x2 = Math.max(...nodes.map((n) => n.x)) + 90;
  const y1 = Math.min(...nodes.map((n) => n.y)) - 40, y2 = Math.max(...nodes.map((n) => n.y)) + 40;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edgeWidth = Math.max(2, (x2 - x1) / 180);
  const nodeStroke = Math.max(1.5, (x2 - x1) / 300);
  return (
    <svg viewBox={`${x1} ${y1} ${x2 - x1} ${y2 - y1}`} preserveAspectRatio="xMidYMid meet">
      {(graph.edges || []).map((edge, i) => {
        const a = byId.get(edge.source), b = byId.get(edge.target);
        if (!a || !b) return null;
        return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--label-4)" strokeWidth={edgeWidth} />;
      })}
      {nodes.map((n) => <rect key={n.id} x={n.x - 70} y={n.y - 22} width={140} height={44} rx={12} fill="var(--surface)" stroke="var(--sep-strong)" strokeWidth={nodeStroke} />)}
    </svg>
  );
}

function ProjectCard({ project, index = 0, busy, editing, draftName, onDraftName, onOpen, onRenameStart, onRenameSubmit, onRenameCancel, onDuplicate, onDelete, menuOpen, onToggleMenu }) {
  const graph = useMemo(() => parseGraph(project), [project.serializedState]);
  const blockCount = graph?.nodes?.length ?? 0;

  function cardClick(event) {
    if (editing || menuOpen) return;
    onOpen(project);
  }
  function cardKey(event) {
    if ((event.key === 'Enter' || event.key === ' ') && !editing) { event.preventDefault(); onOpen(project); }
  }

  return (
    <div className="proj-card" role="button" tabIndex={0} onClick={cardClick} onKeyDown={cardKey} style={{ '--i': index }}>
      <div className="proj-thumb"><ProjectThumb graph={graph} /></div>
      <div className="proj-meta">
        {editing ? (
          <form className="rename-form" onClick={(e) => e.stopPropagation()} onSubmit={(event) => { event.preventDefault(); onRenameSubmit(project, draftName); }}>
            <label>Project name<input className="field" autoFocus maxLength={160} value={draftName} onChange={(event) => onDraftName(event.target.value)} /></label>
            <div className="rename-actions">
              <Button type="submit" size="sm" disabled={busy || !draftName.trim()}>Save</Button>
              <Button type="button" size="sm" variant="plain" onClick={() => onRenameCancel()}>Cancel</Button>
            </div>
          </form>
        ) : (
          <>
            <b>{project.name}</b>
            <span>{blockCount} block{blockCount === 1 ? '' : 's'}, edited {timeAgo(project.updatedAtMs).toLowerCase()}{project.pending && ' · sync pending'}</span>
          </>
        )}
      </div>
      <button
        type="button"
        className={`icon-btn more${menuOpen ? ' open' : ''}`}
        aria-label={`Options for ${project.name}`}
        aria-expanded={menuOpen}
        onClick={(e) => { e.stopPropagation(); onToggleMenu(project.id); }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16"><circle cx="3" cy="8" r="1.5" fill="currentColor" /><circle cx="8" cy="8" r="1.5" fill="currentColor" /><circle cx="13" cy="8" r="1.5" fill="currentColor" /></svg>
      </button>
      {menuOpen && (
        <div className="card-menu" onClick={(e) => e.stopPropagation()}>
          <button type="button" onClick={() => onOpen(project)}>Open</button>
          <button type="button" onClick={() => onRenameStart(project)}>Rename</button>
          <button type="button" onClick={() => onDuplicate(project)} disabled={busy}>Duplicate</button>
          <hr />
          <button type="button" className="danger" onClick={() => { onToggleMenu(project.id); onDelete(project.id); }} disabled={busy}>Delete…</button>
        </div>
      )}
    </div>
  );
}

/** Placeholder cards with the exact .proj-card geometry, so the grid doesn't reflow when projects arrive. */
function ProjectCardSkeleton({ index }) {
  return (
    <div className="proj-card proj-card--skeleton" aria-hidden="true" style={{ '--i': index }}>
      <div className="proj-thumb" />
      <div className="proj-meta">
        <div className="skel skel-line skel-line--title" style={{ '--i': index }} />
        <div className="skel skel-line skel-line--meta" style={{ '--i': index }} />
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { user, profile, logout } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const fileInputRef = useRef(null);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [draftName, setDraftName] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const [menuOpenId, setMenuOpenId] = useState(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [githubCardOpen, setGithubCardOpen] = useState(false);
  const [pasteMermaidOpen, setPasteMermaidOpen] = useState(false);
  const newProjectBtnRef = useRef(null);
  const cloneRepoBtnRef = useRef(null);
  const pasteMermaidBtnRef = useRef(null);
  const deleteDialogRef = useRef(null);
  useFocusTrap(deleteDialogRef, !!deletingId);
  const workspaceId = profile.personalWorkspaceId;

  useEffect(() => {
    const outcome = searchParams.get('github');
    if (!outcome) return;
    const entry = GITHUB_CALLBACK_NOTICES[outcome];
    if (entry) { if (entry.kind === 'error') setError(entry.text); else setNotice(entry.text); }
    setSearchParams((params) => { params.delete('github'); return params; }, { replace: true });
  }, [searchParams, setSearchParams]);

  const refresh = useCallback(async () => {
    try { setProjects(await listProjects(user.uid, workspaceId)); setError(''); }
    catch (err) { setError(err.message || 'Could not load projects.'); }
    finally { setLoading(false); }
  }, [user.uid, workspaceId]);

  useEffect(() => {
    refresh();
    syncPendingProjects(user.uid).then(refresh).catch(() => {});
  }, [refresh, user.uid]);
  useEffect(() => { preloadEditorPage(); }, []);
  useEffect(() => {
    async function online() { await syncPendingProjects(user.uid); await refresh(); }
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [user.uid, refresh]);
  useEffect(() => {
    if (!menuOpenId) return;
    const close = () => setMenuOpenId(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [menuOpenId]);

  async function perform(action) {
    setBusy(true); setError(''); setNotice('');
    try { return await action(); }
    catch (err) {
      if (err instanceof ProjectLimitError) setUpgradeOpen(true);
      else setError(err.message || 'Could not complete that action.');
      return null;
    }
    finally { setBusy(false); await refresh(); }
  }

  /** Fast path for the upgrade prompt; the service and Firestore rules enforce the same cap. */
  function hasProjectSlot() {
    if (canCreateProject(profile.plan, projects.length)) return true;
    track('plan_limit', { kind: 'projects' });
    setUpgradeOpen(true);
    return false;
  }

  async function addProject() {
    if (!hasProjectSlot()) return;
    const project = await perform(() => createProject(user.uid, workspaceId));
    if (project) navigate(`/app/${encodeURIComponent(project.id)}`);
  }

  async function handleFileChosen(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    let sourceRecord;
    try {
      const data = JSON.parse(await file.text());
      const graph = data.graph;
      if (!graph || !Array.isArray(graph.nodes)) throw new Error('That file is not a FlowBlocks GraphIR export (.flowblocks.json).');
      sourceRecord = { name: graph.project?.name || 'Imported system', graph, versions: data.versions || [], headVersionId: data.headVersionId || null, viewports: data.viewports || {} };
    } catch (err) {
      setError(err.message?.startsWith('That file') ? err.message : 'Could not read that file. Choose a FlowBlocks GraphIR JSON export.');
      return;
    }
    if (!hasProjectSlot()) return;
    const project = await perform(() => createProject(user.uid, workspaceId, sourceRecord.name, sourceRecord));
    if (project) navigate(`/app/${encodeURIComponent(project.id)}`);
  }

  function openProject(project) { navigate(`/app/${encodeURIComponent(project.id)}`); }
  function startRename(project) { setMenuOpenId(null); setEditingId(project.id); setDraftName(project.name); }
  async function submitRename(project, name) {
    name = name.trim();
    if (!name || name === project.name) { setEditingId(null); return; }
    const result = await perform(() => renameProject(project, name));
    if (result?.status === 'conflict' || result?.status === 'error') setError(result.error.message);
    if (result?.status === 'local') setNotice('Rename saved locally. Cloud sync is pending.');
    setEditingId(null);
  }
  async function duplicate(project) {
    setMenuOpenId(null);
    if (!hasProjectSlot()) return;
    const copy = await perform(() => duplicateProject(project, user.uid, workspaceId));
    if (copy?.pending) setNotice('Copy saved locally. Cloud sync is pending.');
  }
  async function remove(project) {
    const result = await perform(() => deleteProject(project));
    if (result?.status === 'conflict' || result?.status === 'error') setError(result.error.message);
    if (result?.status === 'local') setNotice('Delete queued locally. It will sync when the network returns.');
    setDeletingId(null);
  }

  return <main className="home">
    <div className="home-inner">
      <div className="home-topline">
        <span className="user-chip">
          <span className="user-avatar" aria-hidden="true">{(user.email || '?').charAt(0).toUpperCase()}</span>
          <span className="user-email">{user.email}</span>
        </span>
        <Button as={Link} to="/billing" variant="plain">Billing</Button>
        <Button as={Link} to="/settings" variant="plain">Settings</Button>
        <Button type="button" variant="plain" onClick={() => logout()} disabled={busy}>Log out</Button>
      </div>
      <div className="home-hero">
        <div><h1>FlowBlocks</h1><p>Paste a Mermaid flowchart and shape the system directly. Every block, note and version syncs to your account.</p></div>
        <div className="home-hero-actions">
          <Button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy}>Import JSON</Button>
          <Button ref={cloneRepoBtnRef} type="button" onClick={() => setGithubCardOpen(true)} disabled={busy}>Clone repo</Button>
          <Button ref={pasteMermaidBtnRef} type="button" onClick={() => setPasteMermaidOpen(true)} disabled={busy}>Paste Mermaid</Button>
          <Button ref={newProjectBtnRef} type="button" variant="primary" onClick={addProject} disabled={busy}>New project</Button>
          <input ref={fileInputRef} type="file" accept="application/json,.json" hidden onChange={handleFileChosen} />
        </div>
      </div>
      {error && <p className="notice error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      <h2>Recent projects</h2>
      {loading ? <>
        <p className="visually-hidden" role="status">Loading projects…</p>
        <div className="proj-grid">{[0, 1, 2].map((i) => <ProjectCardSkeleton key={i} index={i} />)}</div>
      </> : <>
        <div className="proj-grid">
          <button type="button" className="new-card" onClick={addProject} disabled={busy}>
            <div>
              <svg width="22" height="22" viewBox="0 0 22 22"><path d="M11 3v16M3 11h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
              New project
            </div>
          </button>
          {projects.map((project, index) => (
            <ProjectCard
              key={project.id}
              index={index + 1}
              project={project}
              busy={busy}
              editing={editingId === project.id}
              draftName={draftName}
              onDraftName={setDraftName}
              onOpen={openProject}
              onRenameStart={startRename}
              onRenameSubmit={submitRename}
              onRenameCancel={() => setEditingId(null)}
              onDuplicate={duplicate}
              onDelete={setDeletingId}
              menuOpen={menuOpenId === project.id}
              onToggleMenu={(id) => setMenuOpenId((current) => (current === id ? null : id))}
            />
          ))}
        </div>
        {projects.length === 0 && <p className="empty-hint">No projects yet. Create one to get started.</p>}
      </>}
    </div>
    {deletingId && <div className="modal-backdrop" role="presentation"><div className="panel confirm-card" ref={deleteDialogRef} role="dialog" aria-modal="true" aria-labelledby="delete-title"><h2 id="delete-title">Delete project?</h2><p>This removes the project and its versions from your workspace.</p><div><Button type="button" onClick={() => setDeletingId(null)}>Cancel</Button><Button type="button" variant="danger" solid onClick={() => remove(projects.find((p) => p.id === deletingId))} disabled={busy}>Delete project</Button></div></div></div>}
    <UpgradeSheet
      open={upgradeOpen}
      action="Make room for your next system"
      benefit={`Free includes ${entitlementsFor('free').projectLimit} projects. Upgrade to Pro for unlimited projects, ${entitlementsFor('pro').nodeEdgeLimit.toLocaleString('en-US')} blocks and connections per project, and ${entitlementsFor('pro').aiMonthlyLimit} AI requests a month.`}
      ctaLabel="Try Pro for 7 days"
      returnFocusRef={newProjectBtnRef}
      onClose={() => setUpgradeOpen(false)}
    />
    {githubCardOpen && <GitHubConnectCard onClose={() => setGithubCardOpen(false)} returnFocusRef={cloneRepoBtnRef} />}
    {pasteMermaidOpen && <PasteMermaidCard onClose={() => setPasteMermaidOpen(false)} returnFocusRef={pasteMermaidBtnRef} />}
  </main>;
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import EditorShell from '../features/editor/EditorShell.jsx';
import FeatureBoundary from '../features/editor/FeatureBoundary.jsx';
import UpgradeSheet from '../components/UpgradeSheet.jsx';
import ConflictSheet from '../components/ConflictSheet.jsx';
import Button from '../components/ui/Button.jsx';
import LaunchScreen from '../components/ui/LaunchScreen.jsx';
import StatePage from '../components/ui/StatePage.jsx';
import { toast } from '../components/ui/Toast.jsx';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { entitlementsFor } from '../features/entitlements.js';
import { watchAiUsage } from '../services/billingService.js';
import { cacheDelete, cachePut } from '../services/localProjectCache.js';
import { createProject, getCloudProject, getProject, saveProjectRecord } from '../services/projectService.js';
import { recoveryName } from '../services/conflict.js';
import { errorCode, track as trackEvent } from '../services/telemetry.js';
import { download, fileBase, graphJSON } from '../features/editor/io.js';
import { createEditorStore } from '../features/editor/state/createEditorStore.js';
import { createGraphActions } from '../features/editor/state/graphActions.js';
import { createAutosave } from '../features/editor/persistence/autosave.js';

/** How long the launch screen's exit fade runs before it unmounts (matches --t-med + a frame). */
const LEAVE_MS = 240;

/** Toolbar save-status label per autosave status. */
const SAVE_LABELS = { editing: 'Editing…', saving: 'Saving…', saved: 'Saved', local: 'Saved locally • sync pending', error: 'Error • local copy kept', conflict: 'Conflict • sync paused' };

/**
 * The native editor page — owns the editor store directly (no iframe, no postMessage bridge),
 * its autosave controller (features/editor/persistence/autosave.js) and cloud-conflict resolution.
 */
export default function EditorPage() {
  const { projectId } = useParams();
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [project, setProject] = useState(null);
  const [status, setStatus] = useState('Loading…');
  const [error, setError] = useState(null);
  const [aiUsage, setAiUsage] = useState(null);
  const [upgradePrompt, setUpgradePrompt] = useState(null);
  const [reveal, setReveal] = useState('booting'); // 'booting' | 'leaving' | 'shown'
  const [loadError, setLoadError] = useState(null);
  const [conflict, setConflict] = useState(null); // null | { open: boolean }

  const entitlements = useMemo(() => ({ plan: profile?.plan, ...entitlementsFor(profile?.plan) }), [profile?.plan]);

  const store = useMemo(() => createEditorStore({
    limits: { nodeLimit: entitlements.nodeLimit, nodeEdgeLimit: entitlements.nodeEdgeLimit, versionLimit: entitlements.versionLimit },
    onNotice: (n) => {
      if (n.kind === 'limit') { toast(n.message, 'error'); setUpgradePrompt({ action: n.message, benefit: n.detail || '' }); trackEvent('plan_limit', { kind: 'graph' }); }
      else toast(n.message, n.kind === 'ok' ? 'ok' : n.kind);
    }
  }), [projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  // The stage registers its block sizer here, so proposals can size new blocks before preview.
  const sizerBox = useMemo(() => ({ get: null }), [store]);
  const track = useCallback((event, params) => trackEvent(event, params), []);
  const actions = useMemo(() => createGraphActions(store, {
    notify: (kind, message, extra) => {
      if (kind === 'error') toast(message, 'error');
      else toast(message, kind === 'ok' ? 'ok' : 'info', extra?.undo ? { action: { label: 'Undo', onClick: () => store.undo() } } : undefined);
    },
    track,
    getSizer: () => (sizerBox.get ? sizerBox.get() : null)
  }), [store, sizerBox, track]);

  useEffect(() => { store.setLimits({ nodeLimit: entitlements.nodeLimit, nodeEdgeLimit: entitlements.nodeEdgeLimit, versionLimit: entitlements.versionLimit }); }, [store, entitlements]);
  useEffect(() => watchAiUsage(user.uid, setAiUsage), [user.uid]);

  /* ---------- autosave: store → local write-ahead cache → revision-checked cloud save.
   * The state machine lives in persistence/autosave.js (unit-tested); this page maps its
   * statuses to the toolbar label / banner and owns conflict resolution. ---------- */
  const autosave = useMemo(() => createAutosave({
    store,
    save: saveProjectRecord,
    cache: cachePut,
    onStatus: (s, err) => {
      setStatus(SAVE_LABELS[s] || s);
      if (s === 'saved' || s === 'local') setError(null);
      if (s === 'error') { setError(err?.message || 'Cloud save failed.'); trackEvent('save_failed', { reason: errorCode(err) }); }
    },
    onConflict: (kind) => { setConflict({ open: true }); trackEvent('save_conflict', { kind }); }
  }), [store]);
  useEffect(() => () => { autosave.dispose(); }, [autosave]);
  useEffect(() => {
    const online = () => autosave.online();
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [autosave]);

  /* ---------- load + one-time Mermaid import handoff ---------- */
  const pendingRecoveryRef = useRef(null); // local graph + versions to keep after "load cloud"

  useEffect(() => {
    let active = true;
    autosave.detach();
    setProject(null); setReveal('booting'); setLoadError(null); setConflict(null);
    getProject(projectId, user.uid).then((next) => {
      if (!active) return;
      setProject(next);
      setStatus(next.conflict ? SAVE_LABELS.conflict : next.pending ? SAVE_LABELS.local : SAVE_LABELS.saved);
    }).catch((err) => { if (active) { setError(err.message); setStatus('Error'); } });
    return () => { active = false; };
  }, [projectId, user.uid, autosave]);

  useEffect(() => {
    if (!project) return;
    let record;
    try { record = JSON.parse(project.serializedState); }
    catch { setLoadError('The saved project data is invalid (could not be parsed). Export a backup from another device if you have one, and contact support if this persists.'); return; }
    let repairs, issues;
    try { ({ repairs, issues } = store.load(record)); }
    catch (err) { setLoadError(err.message || 'This project could not be opened.'); return; }
    if (repairs.length) toast('This project was updated to the current format.', 'info');
    const blockingIssues = issues.filter((i) => i.level === 'error');
    if (blockingIssues.length) toast('Some parts of this project could not be read and were left as-is.', 'warn');

    // Autosave starts after the load, so loading itself is never written back.
    autosave.attach(project, { conflict: !!project.conflict });

    const key = `flowblocks.importMermaid.${projectId}`;
    const text = sessionStorage.getItem(key);
    if (text) { sessionStorage.removeItem(key); actions.importMermaid(text); }

    const recovery = pendingRecoveryRef.current;
    pendingRecoveryRef.current = null;
    if (recovery) {
      store.mergeVersions(recovery.versions); // versions only this device had
      if (JSON.stringify(recovery.graph) !== JSON.stringify(store.getState().graph)) store.addRecoverySnapshot(recovery.graph, recovery.name);
    }

    requestAnimationFrame(() => requestAnimationFrame(() => setReveal((r) => (r === 'booting' ? 'leaving' : r))));
  }, [project]); // eslint-disable-line react-hooks/exhaustive-deps

  const openedAtRef = useRef(typeof performance !== 'undefined' ? performance.now() : 0);
  useEffect(() => { openedAtRef.current = typeof performance !== 'undefined' ? performance.now() : 0; }, [projectId]);
  useEffect(() => {
    if (reveal !== 'shown') return;
    const g = store.getState().graph;
    trackEvent('project_open', { nodes: g?.nodes.length || 0, edges: g?.edges.length || 0, ms: (typeof performance !== 'undefined' ? performance.now() : 0) - openedAtRef.current });
  }, [reveal]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (reveal !== 'leaving') return undefined;
    const t = setTimeout(() => setReveal('shown'), LEAVE_MS);
    return () => clearTimeout(t);
  }, [reveal]);

  /* ---------- cloud conflict resolution: pick a side, keep the other as a recovery snapshot ---------- */
  const loadCloudCopy = useCallback(() => getCloudProject(projectId, user.uid), [projectId, user.uid]);
  const keepLocal = useCallback(async (cloud) => {
    let cloudRecord = null;
    try { cloudRecord = JSON.parse(cloud.serializedState); } catch { /* unreadable cloud copy: nothing to keep */ }
    store.mergeVersions(cloudRecord?.versions); // versions saved on the other device survive too
    if (cloudRecord?.graph && JSON.stringify(cloudRecord.graph) !== JSON.stringify(store.getState().graph)) store.addRecoverySnapshot(cloudRecord.graph, recoveryName('cloud'));
    setConflict(null); setError(null);
    trackEvent('conflict_resolved', { choice: 'keep_local' });
    // Rebase onto the reviewed cloud revision: the save transaction still refuses if it moved again.
    await autosave.rebase({ revision: cloud.revision, pendingCreate: false, conflict: false });
  }, [store, autosave]);
  const loadCloud = useCallback(async (cloud) => {
    pendingRecoveryRef.current = { graph: store.getState().graph, versions: store.getState().versions, name: recoveryName('local') };
    autosave.detach();
    await cachePut(cloud);
    setConflict(null); setError(null); setStatus(SAVE_LABELS.saved);
    trackEvent('conflict_resolved', { choice: 'load_cloud' });
    setProject(cloud); // reloads the store, re-attaches autosave, then adds the recovery snapshot
  }, [store, autosave]);
  const saveAsNew = useCallback(async () => {
    const record = store.record();
    try {
      const created = await createProject(user.uid, profile?.personalWorkspaceId || `personal_${user.uid}`, `${record.graph.project.name} (recovered)`, record);
      autosave.pause();
      await cacheDelete(projectId); // the stale pending copy of the deleted project
      setConflict(null);
      trackEvent('conflict_resolved', { choice: 'save_as_new' });
      navigate(`/app/${encodeURIComponent(created.id)}`, { replace: true });
    } catch (err) { toast(err.message || 'Could not create the project.', 'error'); }
  }, [store, autosave, user.uid, profile?.personalWorkspaceId, projectId, navigate]);
  const exportLocal = useCallback(() => {
    const s = store.getState();
    download(`${fileBase(s.graph)}.flowblocks.json`, new Blob([graphJSON(s)], { type: 'application/json' }));
  }, [store]);

  // The store (graph + autosave) lives here, above the shell — so if the editor UI itself crashes,
  // the work is still intact and exportable, and the UI can be remounted without a reload.
  const shell = <FeatureBoundary name="The editor" fallback={(retry) => (
    <StatePage title="The editor hit a problem" message="Your system is safe — changes are saved on this device and sync as usual. Reopen the editor, or export a copy first.">
      <Button type="button" variant="primary" onClick={retry}>Reopen editor</Button>
      <Button type="button" onClick={exportLocal}>Export this device’s copy</Button>
      <Button as={Link} to="/app" variant="plain">Back to projects</Button>
    </StatePage>
  )}>
    <EditorShell store={store} actions={actions} sizerBox={sizerBox} track={track} entitlements={entitlements} aiUsage={aiUsage} saveStatus={status} onHome={() => navigate('/app')} onUpgradePrompt={(action, benefit) => setUpgradePrompt({ action, benefit })} />
  </FeatureBoundary>;
  if (!project && error) return <StatePage title="Could not open project" message={error}><Button as={Link} to="/app" variant="primary">Back to projects</Button></StatePage>;
  if (loadError) return <StatePage title="Could not open project" message={loadError}><Button as={Link} to="/app" variant="primary">Back to projects</Button></StatePage>;
  if (!project || reveal !== 'shown') {
    return <>
      {project && shell}
      <LaunchScreen label={project?.name ? `Opening “${project.name}”…` : 'Opening project…'} leaving={reveal === 'leaving'} />
    </>;
  }
  return <>
    {shell}
    {error && !conflict && <div className="sync-alert" role="alert">{error}</div>}
    {conflict && !conflict.open && <div className="sync-alert" role="alert">
      This project changed somewhere else. Cloud sync is paused; your edits here are safe.
      <button type="button" className="sync-alert__action" onClick={() => setConflict({ open: true })}>Resolve</button>
    </div>}
    {conflict?.open && <ConflictSheet
      loadCloud={loadCloudCopy}
      localRecord={() => store.record()}
      onKeepLocal={keepLocal}
      onLoadCloud={loadCloud}
      onSaveAsNew={saveAsNew}
      onExport={exportLocal}
      onLater={() => setConflict({ open: false })}
    />}
    <UpgradeSheet
      open={!!upgradePrompt}
      action={upgradePrompt?.action || ''}
      benefit={upgradePrompt?.benefit || ''}
      onClose={() => setUpgradePrompt(null)}
    />
  </>;
}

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

/** How long the launch screen's exit fade runs before it unmounts (matches --t-med + a frame). */
const LEAVE_MS = 240;

/**
 * The native editor page — owns the editor store directly (no iframe, no postMessage bridge).
 * Persistence keeps the exact debounce/conflict/offline state machine the iframe version used
 * (this logic never depended on the iframe); only the "what changed" signal moved from a
 * postMessage 'snapshot' event to the store's own subscription.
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

  /* ---------- load + one-time Mermaid import handoff ---------- */
  const projectRef = useRef(null);
  const latestRef = useRef(null);
  const savingRef = useRef(false);
  const timerRef = useRef(null);
  const stoppedRef = useRef(false);
  const pendingRecoveryRef = useRef(null); // local graph to keep as a snapshot after "load cloud"

  useEffect(() => {
    let active = true;
    projectRef.current = null; latestRef.current = null; stoppedRef.current = false;
    setProject(null); setReveal('booting'); setLoadError(null);
    getProject(projectId, user.uid).then((next) => {
      if (!active) return;
      projectRef.current = next; setProject(next);
      if (next.conflict) { stoppedRef.current = true; setStatus('Conflict • sync paused'); setConflict({ open: true }); trackEvent('save_conflict', { kind: 'on_open' }); }
      else setStatus(next.pending ? 'Saved locally • sync pending' : 'Saved');
    }).catch((err) => { if (active) { setError(err.message); setStatus('Error'); } });
    return () => { active = false; clearTimeout(timerRef.current); };
  }, [projectId, user.uid]);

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

    const key = `flowblocks.importMermaid.${projectId}`;
    const text = sessionStorage.getItem(key);
    if (text) { sessionStorage.removeItem(key); actions.importMermaid(text); }

    const recovery = pendingRecoveryRef.current;
    pendingRecoveryRef.current = null;
    if (recovery) {
      const merged = store.mergeVersions(recovery.versions); // versions only this device had
      const changed = JSON.stringify(recovery.graph) !== JSON.stringify(store.getState().graph);
      if (changed) store.addRecoverySnapshot(recovery.graph, recovery.name);
      if (merged || changed) setTimeout(onSnapshot, 0); // persist now; the store subscription re-attaches after this effect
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

  /* ---------- autosave: same debounce/conflict/offline machine as before, now driven by the
   * store's own subscription instead of a postMessage 'snapshot' event ---------- */
  const flush = useCallback(async () => {
    if (savingRef.current || stoppedRef.current || !latestRef.current || !projectRef.current) return;
    savingRef.current = true;
    const record = latestRef.current;
    setStatus('Saving…');
    const result = await saveProjectRecord(projectRef.current, record).catch((err) => ({ status: 'local', error: err, project: projectRef.current }));
    projectRef.current = result.project;
    savingRef.current = false;
    if (result.status === 'conflict') { stoppedRef.current = true; setStatus('Conflict • sync paused'); setConflict({ open: true }); trackEvent('save_conflict', { kind: 'on_save' }); return; }
    if (result.status === 'local') { setStatus('Saved locally • sync pending'); setError(null); }
    else if (result.status === 'error') { setStatus('Error • local copy kept'); setError(result.error?.message || 'Cloud save failed.'); trackEvent('save_failed', { reason: errorCode(result.error) }); }
    else { setStatus('Saved'); setError(null); }
    if (latestRef.current !== record && !stoppedRef.current) {
      const newer = latestRef.current;
      await cachePut({ ...projectRef.current, name: newer.graph.project.name, serializedState: JSON.stringify(newer), updatedAtMs: Date.now(), pending: true });
      clearTimeout(timerRef.current); timerRef.current = setTimeout(flush, 800);
    }
  }, []);

  // Two debounce stages, matching what the iframe bridge already did: ~400ms after the graph
  // settles → compute the record and cache it locally ("Saving…"); ~800ms after that → the actual
  // cloud write (flush, below). `rev` (not `positionsRev`) gates this so a 60fps drag never
  // serializes the whole graph on every pointermove — only real commits do.
  const onSnapshot = useCallback(async () => {
    if (stoppedRef.current || !projectRef.current) return;
    const record = store.record();
    const serializedState = JSON.stringify(record);
    if (serializedState === projectRef.current.serializedState) { setStatus('Saved'); return; }
    latestRef.current = record;
    setStatus('Saving…');
    await cachePut({ ...projectRef.current, name: record.graph.project.name, serializedState, updatedAtMs: Date.now(), pending: true });
    clearTimeout(timerRef.current); timerRef.current = setTimeout(flush, 800);
  }, [store, flush]);

  const snapshotTimerRef = useRef(null);
  // `rev` covers graph/view changes; `versions` covers saving a version or a recovery snapshot,
  // which don't bump `rev` (so an in-flight layout isn't aborted) but must still be persisted.
  const lastSeenRef = useRef({ rev: -1, versions: null });
  useEffect(() => {
    if (!project) return undefined;
    return store.subscribe((s) => {
      if (s.rev === lastSeenRef.current.rev && s.versions === lastSeenRef.current.versions) return;
      lastSeenRef.current = { rev: s.rev, versions: s.versions };
      if (!s.dirty || stoppedRef.current || !projectRef.current) return;
      setStatus('Editing…');
      clearTimeout(snapshotTimerRef.current);
      snapshotTimerRef.current = setTimeout(onSnapshot, 400);
    });
  }, [project, store, onSnapshot]);
  useEffect(() => () => clearTimeout(snapshotTimerRef.current), []);

  useEffect(() => {
    function online() { if (latestRef.current && !stoppedRef.current) { clearTimeout(timerRef.current); timerRef.current = setTimeout(flush, 0); } }
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [flush]);

  useEffect(() => () => {
    clearTimeout(timerRef.current);
    if (latestRef.current && projectRef.current && !stoppedRef.current) saveProjectRecord(projectRef.current, latestRef.current).catch(() => {});
  }, []);

  useEffect(() => {
    if (project?.pending && !project.conflict) {
      latestRef.current = JSON.parse(project.serializedState);
      clearTimeout(timerRef.current); timerRef.current = setTimeout(flush, 1000);
    }
  }, [project, flush]);

  /* ---------- cloud conflict resolution: pick a side, keep the other as a recovery snapshot ---------- */
  const loadCloudCopy = useCallback(() => getCloudProject(projectId, user.uid), [projectId, user.uid]);
  const resumeSync = () => { stoppedRef.current = false; setConflict(null); setError(null); };
  const keepLocal = useCallback(async (cloud) => {
    let cloudRecord = null;
    try { cloudRecord = JSON.parse(cloud.serializedState); } catch { /* unreadable cloud copy: nothing to keep */ }
    store.mergeVersions(cloudRecord?.versions); // versions saved on the other device survive too
    if (cloudRecord?.graph && JSON.stringify(cloudRecord.graph) !== JSON.stringify(store.getState().graph)) store.addRecoverySnapshot(cloudRecord.graph, recoveryName('cloud'));
    // Rebase onto the cloud revision: the save transaction still refuses if it moves again meanwhile.
    projectRef.current = { ...projectRef.current, revision: cloud.revision, pendingCreate: false, conflict: false };
    latestRef.current = store.record();
    resumeSync();
    trackEvent('conflict_resolved', { choice: 'keep_local' });
    clearTimeout(timerRef.current);
    await flush();
  }, [store, flush]);
  const loadCloud = useCallback(async (cloud) => {
    pendingRecoveryRef.current = { graph: store.getState().graph, versions: store.getState().versions, name: recoveryName('local') };
    await cachePut(cloud);
    projectRef.current = cloud; latestRef.current = null;
    clearTimeout(timerRef.current);
    resumeSync(); setStatus('Saved');
    trackEvent('conflict_resolved', { choice: 'load_cloud' });
    setProject(cloud);
  }, [store]);
  const saveAsNew = useCallback(async () => {
    const record = store.record();
    try {
      const created = await createProject(user.uid, profile?.personalWorkspaceId || `personal_${user.uid}`, `${record.graph.project.name} (recovered)`, record);
      stoppedRef.current = true; latestRef.current = null;
      await cacheDelete(projectId); // the stale pending copy of the deleted project
      setConflict(null);
      trackEvent('conflict_resolved', { choice: 'save_as_new' });
      navigate(`/app/${encodeURIComponent(created.id)}`, { replace: true });
    } catch (err) { toast(err.message || 'Could not create the project.', 'error'); }
  }, [store, user.uid, profile?.personalWorkspaceId, projectId, navigate]);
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

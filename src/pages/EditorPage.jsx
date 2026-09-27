import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import LegacyFrame from '../components/LegacyFrame.jsx';
import UpgradeSheet from '../components/UpgradeSheet.jsx';
import Button from '../components/ui/Button.jsx';
import LaunchScreen from '../components/ui/LaunchScreen.jsx';
import StatePage from '../components/ui/StatePage.jsx';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { entitlementsFor } from '../features/entitlements.js';
import { watchAiUsage } from '../services/billingService.js';
import { cachePut } from '../services/localProjectCache.js';
import { getProject, saveProjectRecord } from '../services/projectService.js';

export default function EditorPage() {
  const { projectId } = useParams();
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [project, setProject] = useState(null);
  const [status, setStatus] = useState('Loading…');
  const [error, setError] = useState(null);
  const [aiUsage, setAiUsage] = useState(null);
  const [upgradePrompt, setUpgradePrompt] = useState(null);
  const [importMermaid, setImportMermaid] = useState(null);

  useEffect(() => {
    const key = `flowblocks.importMermaid.${projectId}`;
    const text = sessionStorage.getItem(key);
    if (text) sessionStorage.removeItem(key); // one-time handoff, never re-trigger on reload
    setImportMermaid(text || null);
  }, [projectId]);

  useEffect(() => watchAiUsage(user.uid, setAiUsage), [user.uid]);
  const projectRef = useRef(null);
  const latestRef = useRef(null);
  const savingRef = useRef(false);
  const timerRef = useRef(null);
  const stoppedRef = useRef(false);

  useEffect(() => {
    let active = true;
    projectRef.current = null; latestRef.current = null; stoppedRef.current = false;
    getProject(projectId, user.uid).then((next) => {
      if (!active) return;
      projectRef.current = next; setProject(next);
      if (next.conflict) { stoppedRef.current = true; setStatus('Conflict'); setError('A newer cloud version exists. Your local copy is preserved. Export it before resolving the conflict.'); }
      else setStatus(next.pending ? 'Saved locally • sync pending' : 'Saved');
    }).catch((err) => { if (active) { setError(err.message); setStatus('Error'); } });
    return () => { active = false; clearTimeout(timerRef.current); };
  }, [projectId, user.uid]);

  const flush = useCallback(async () => {
    if (savingRef.current || stoppedRef.current || !latestRef.current || !projectRef.current) return;
    savingRef.current = true;
    const record = latestRef.current;
    setStatus('Saving…');
    const result = await saveProjectRecord(projectRef.current, record).catch((err) => ({ status: 'local', error: err, project: projectRef.current }));
    projectRef.current = result.project;
    savingRef.current = false;
    if (result.status === 'conflict') { stoppedRef.current = true; setStatus('Conflict'); setError(result.error.message); return; }
    if (result.status === 'local') { setStatus('Saved locally • sync pending'); setError(null); }
    else if (result.status === 'error') { setStatus('Error • local copy kept'); setError(result.error?.message || 'Cloud save failed.'); }
    else { setStatus('Saved'); setError(null); }
    if (latestRef.current !== record && !stoppedRef.current) {
      const newer = latestRef.current;
      await cachePut({ ...projectRef.current, name: newer.graph.project.name, serializedState: JSON.stringify(newer), updatedAtMs: Date.now(), pending: true });
      clearTimeout(timerRef.current); timerRef.current = setTimeout(flush, 800);
    }
  }, []);

  const onSnapshot = useCallback(async (record) => {
    if (stoppedRef.current || !projectRef.current) return;
    const clean = structuredClone(record);
    delete clean._skipVersionBlobs;
    const serializedState = JSON.stringify(clean);
    if (serializedState === projectRef.current.serializedState) { setStatus('Saved'); return; }
    latestRef.current = clean;
    setStatus('Saving…');
    await cachePut({ ...projectRef.current, name: clean.graph.project.name, serializedState, updatedAtMs: Date.now(), pending: true });
    clearTimeout(timerRef.current); timerRef.current = setTimeout(flush, 800);
  }, [flush]);

  const onDirty = useCallback(() => { if (!stoppedRef.current) setStatus('Editing…'); }, []);
  const onHome = useCallback(() => navigate('/app'), [navigate]);

  useEffect(() => {
    function online() { if (latestRef.current && !stoppedRef.current) { clearTimeout(timerRef.current); timerRef.current = setTimeout(flush, 0); } }
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  }, [flush]);

  useEffect(() => () => {
    clearTimeout(timerRef.current);
    if (latestRef.current && projectRef.current && !stoppedRef.current) {
      saveProjectRecord(projectRef.current, latestRef.current).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (project?.pending && !project.conflict) {
      latestRef.current = JSON.parse(project.serializedState);
      clearTimeout(timerRef.current); timerRef.current = setTimeout(flush, 1000);
    }
  }, [project, flush]);

  if (!project && error) return <StatePage title="Could not open project" message={error}><Button as={Link} to="/app" variant="primary">Back to projects</Button></StatePage>;
  if (!project) return <LaunchScreen label="Opening project…" />;
  let record;
  try { record = JSON.parse(project.serializedState); }
  catch { return <StatePage title="Could not read project" message="The saved project data is invalid."><Button as={Link} to="/app" variant="primary">Back to projects</Button></StatePage>; }
  return <>
    <LegacyFrame
      kind="editor"
      record={record}
      importMermaid={importMermaid}
      entitlements={{ plan: profile.plan, ...entitlementsFor(profile.plan) }}
      aiUsage={aiUsage}
      saveStatus={status}
      onSnapshot={onSnapshot}
      onDirty={onDirty}
      onHome={onHome}
      onUpgradePrompt={(action, benefit) => setUpgradePrompt({ action, benefit })}
    />
    {error && <div className="sync-alert" role="alert">{error}</div>}
    <UpgradeSheet
      open={!!upgradePrompt}
      action={upgradePrompt?.action || ''}
      benefit={upgradePrompt?.benefit || ''}
      onClose={() => setUpgradePrompt(null)}
    />
  </>;
}

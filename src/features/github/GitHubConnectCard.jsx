import React, { useEffect, useRef, useState } from 'react';
import Button from '../../components/ui/Button.jsx';
import { LoadingRow } from '../../components/ui/Spinner.jsx';
import { useAuth } from '../../features/auth/AuthContext.jsx';
import { createInstallState, disconnectInstallation, analyzeRepository, watchInstallations } from '../../services/githubService.js';
import RepoPicker from './RepoPicker.jsx';
import BranchPicker from './BranchPicker.jsx';
import ImportPreview from './ImportPreview.jsx';
import { useFocusTrap } from '../../components/ui/useFocusTrap.js';

/**
 * "Clone repo" entry point + wizard: connect → pick repository → pick branch → import preview.
 * Renders as a single modal, swapping its inner step rather than stacking nested dialogs.
 */
export default function GitHubConnectCard({ onClose, returnFocusRef }) {
  const { user } = useAuth();
  const cardRef = useRef(null);
  useFocusTrap(cardRef, true, { restoreFocus: false }); // the card returns focus itself
  const [installations, setInstallations] = useState(null);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState('');
  const [disconnectingId, setDisconnectingId] = useState(null);
  const [step, setStep] = useState({ kind: 'accounts' });

  useEffect(() => watchInstallations(user.uid, (rows) => setInstallations(rows.filter((r) => r.status === 'active'))), [user.uid]);

  useEffect(() => {
    cardRef.current?.querySelector('button')?.focus();
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function close() {
    onClose?.();
    returnFocusRef?.current?.focus?.();
  }

  async function connect() {
    setConnecting(true); setConnectError('');
    try {
      const { installUrl } = await createInstallState();
      window.location.href = installUrl;
    } catch (err) {
      setConnectError(err.message || 'Could not start the GitHub connection.');
      setConnecting(false);
    }
  }

  async function disconnect(installationId) {
    try { await disconnectInstallation(installationId); }
    catch (err) { setConnectError(err.message || 'Could not disconnect that installation.'); }
    finally { setDisconnectingId(null); }
  }

  async function selectBranch(installationId, repo, branch) {
    setStep({ kind: 'analyzing', installationId, repo, branch });
    try {
      const result = await analyzeRepository({ installationId, owner: repo.owner, repo: repo.name, branch });
      setStep({ kind: 'preview', installationId, repo, branch, result });
    } catch (err) {
      setStep({ kind: 'branches', installationId, repo, error: err.details?.code === 'GITHUB_ANALYSIS_LIMIT_REACHED'
        ? `Repository analysis allowance used up for this billing period (limit: ${err.details.limit}).`
        : (err.message || 'Repository analysis failed. Try again shortly.') });
    }
  }

  let body;
  if (step.kind === 'repos') {
    body = <RepoPicker installationId={step.installationId} onSelect={(repo) => setStep({ kind: 'branches', installationId: step.installationId, repo })} onBack={() => setStep({ kind: 'accounts' })} />;
  } else if (step.kind === 'branches') {
    body = <>
      {step.error && <p className="notice error" role="alert">{step.error}</p>}
      <BranchPicker
        installationId={step.installationId}
        repo={step.repo}
        onSelect={(branch) => selectBranch(step.installationId, step.repo, branch)}
        onBack={() => setStep({ kind: 'repos', installationId: step.installationId })}
      />
    </>;
  } else if (step.kind === 'analyzing') {
    body = <div className="gh-step"><LoadingRow center>Analyzing {step.repo.fullName}@{step.branch}… this can take a few seconds.</LoadingRow></div>;
  } else if (step.kind === 'preview') {
    body = <ImportPreview
      installationId={step.installationId} repo={step.repo} branch={step.branch} result={step.result}
      onCancel={() => setStep({ kind: 'branches', installationId: step.installationId, repo: step.repo })}
      onCreated={close}
    />;
  } else {
    body = <div className="gh-step">
      <h2>Clone repo</h2>
      {connectError && <p className="notice error" role="alert">{connectError}</p>}
      {installations === null && <LoadingRow>Loading…</LoadingRow>}
      {installations && installations.length === 0 && (
        <>
          <p>Connect the FlowBlocks GitHub App to read a repository's structure and generate a system map from it. FlowBlocks only requests read-only Metadata and Contents access — never write access, never a personal token.</p>
          <div className="gh-step-actions">
            <Button type="button" variant="primary" onClick={connect} loading={connecting}>{connecting ? 'Opening GitHub…' : 'Connect GitHub'}</Button>
          </div>
        </>
      )}
      {installations && installations.length > 0 && (
        <>
          <ul className="gh-install-list">
            {installations.map((inst) => (
              <li key={inst.id} className="gh-install-row">
                <span>{inst.ownerLogin}</span>
                <div className="gh-install-actions">
                  <Button type="button" size="sm" onClick={() => setStep({ kind: 'repos', installationId: inst.id })}>Browse repositories</Button>
                  {disconnectingId === inst.id ? (
                    <>
                      <Button type="button" size="sm" variant="danger" solid onClick={() => disconnect(inst.id)}>Confirm disconnect</Button>
                      <Button type="button" size="sm" variant="plain" onClick={() => setDisconnectingId(null)}>Cancel</Button>
                    </>
                  ) : (
                    <Button type="button" size="sm" variant="plain" onClick={() => setDisconnectingId(inst.id)}>Disconnect</Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="gh-step-actions">
            <Button type="button" variant="plain" onClick={connect} loading={connecting}>{connecting ? 'Opening GitHub…' : 'Connect another account'}</Button>
          </div>
        </>
      )}
    </div>;
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={close}>
      <div className="panel gh-modal" ref={cardRef} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {body}
      </div>
    </div>
  );
}

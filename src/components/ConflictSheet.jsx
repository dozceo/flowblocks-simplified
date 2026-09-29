import React, { useEffect, useRef, useState } from 'react';
import Button from './ui/Button.jsx';
import Spinner from './ui/Spinner.jsx';
import { useFocusTrap } from './ui/useFocusTrap.js';
import { describeConflict } from '../services/conflict.js';

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const when = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'unknown time');

/**
 * Cloud-conflict resolution. Sync stays paused until the user picks a side; whichever side loses
 * is kept as an automatic recovery snapshot in Versions, so neither copy is silently discarded.
 *
 * props: loadCloud() → Promise<cloud project | null>, localRecord() → record,
 *        onKeepLocal(cloud), onLoadCloud(cloud), onSaveAsNew(), onExport(), onLater()
 */
export default function ConflictSheet({ loadCloud, localRecord, onKeepLocal, onLoadCloud, onSaveAsNew, onExport, onLater }) {
  const [cloud, setCloud] = useState(undefined); // undefined = loading, null = deleted in cloud
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const sheetRef = useRef(null);
  useFocusTrap(sheetRef);

  useEffect(() => {
    let active = true;
    loadCloud().then((c) => { if (active) setCloud(c); }).catch((err) => { if (active) setLoadError(err.message || 'Could not reach the cloud copy.'); });
    return () => { active = false; };
  }, [loadCloud]);
  useEffect(() => { sheetRef.current?.querySelector('button')?.focus(); }, [cloud]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onLater(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onLater]);

  let review = null;
  if (cloud) {
    let cloudRecord = null;
    try { cloudRecord = JSON.parse(cloud.serializedState); } catch { /* unreadable cloud copy */ }
    review = { ...describeConflict(cloudRecord, localRecord()), unreadable: !cloudRecord };
  }
  const run = (fn) => async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } };

  return (
    <div className="upgrade-sheet-backdrop" role="presentation">
      <div className="upgrade-sheet conflict-sheet" ref={sheetRef} role="alertdialog" aria-modal="true" aria-labelledby="conflict-title" aria-describedby="conflict-body">
        <h2 id="conflict-title">{cloud === null ? 'This project was deleted in the cloud' : 'This project changed somewhere else'}</h2>
        <p id="conflict-body">
          {cloud === null
            ? 'Another device deleted it after this device’s last sync. Your copy here is intact — save it as a new project or export it.'
            : 'Cloud sync is paused so nothing gets overwritten. Your edits on this device are safe.'}
        </p>

        {cloud === undefined && !loadError && <p className="conflict-sheet__status"><Spinner /> Checking the cloud copy…</p>}
        {loadError && <p className="notice error" role="alert">{loadError} You can still export this device’s copy.</p>}
        {review && <dl className="conflict-sheet__review">
          <div><dt>Cloud</dt><dd>{review.unreadable ? 'Unreadable copy' : `${plural(review.cloud.blocks, 'block')} · ${plural(review.cloud.connections, 'connection')}`} · saved {when(cloud.updatedAtMs)}</dd></div>
          <div><dt>This device</dt><dd>{plural(review.local.blocks, 'block')} · {plural(review.local.connections, 'connection')}</dd></div>
          {!review.unreadable && <div><dt>Differences</dt><dd>{review.identical ? 'Same structure — only layout or metadata differs.' : `Compared with the cloud, this device ${review.summary.charAt(0).toLowerCase()}${review.summary.slice(1)}`}</dd></div>}
        </dl>}

        <div className="conflict-sheet__choices">
          {cloud && <>
            <Button type="button" variant="primary" disabled={busy} onClick={run(() => onKeepLocal(cloud))}>Keep this device’s version</Button>
            <p className="help">Replaces the cloud copy. The cloud copy is kept in Versions as a recovery snapshot.</p>
            <Button type="button" disabled={busy || review?.unreadable} onClick={run(() => onLoadCloud(cloud))}>Load the cloud version</Button>
            <p className="help">Replaces this device’s copy. Your edits here are kept in Versions as a recovery snapshot.</p>
          </>}
          {cloud === null && <Button type="button" variant="primary" disabled={busy} onClick={run(onSaveAsNew)}>Save as a new project</Button>}
        </div>
        <div className="upgrade-sheet__actions">
          <Button type="button" variant="plain" disabled={busy} onClick={onLater}>Decide later</Button>
          <Button type="button" variant="plain" disabled={busy} onClick={onExport}>Export this device’s copy</Button>
        </div>
      </div>
    </div>
  );
}

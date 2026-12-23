import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useEditor, keyActivate } from '../EditorContext.js';
import { Memory, collectDroppedFiles, memoryVersion, subscribeMemory } from './memory.js';
import { safeExternalUrl } from './url.js';
import Icon from '../Icon.jsx';

/** Loads an async memory query and re-runs it after any memory write. `null` while loading.
 * Returns `{ items, error }` — use `useMemoryQuery` when callers only need the list (sidebar). */
export function useMemoryQueryState(load, deps) {
  const v = useSyncExternalStore(subscribeMemory, memoryVersion, memoryVersion);
  const [items, setItems] = useState(null);
  const [error, setError] = useState(false);
  // Clear immediately when the query identity changes so a slow load cannot flash the previous target's items.
  const depKey = deps.map((d) => String(d ?? '')).join('\0');
  useEffect(() => { setItems(null); setError(false); }, [depKey]);
  useEffect(() => {
    let live = true;
    load().then((r) => { if (live) { setError(false); setItems(r); } })
      .catch(() => { if (live) { setError(true); setItems([]); } });
    return () => { live = false; };
  }, [v, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return { items, error };
}

/** Same as useMemoryQueryState but returns only the list (null while loading) for existing callers. */
export function useMemoryQuery(load, deps) {
  return useMemoryQueryState(load, deps).items;
}

function openMemoryItem(it, toggleText, toast) {
  if (it.kind === 'link') {
    // Items can come from imported bundles/backups: never open a non-web scheme (javascript:, data:…).
    const url = safeExternalUrl(it.url);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else toast?.('This link can’t be opened — only http(s) and mailto are allowed.', 'warn');
    return;
  }
  if (it.kind === 'text') { toggleText(it.id); return; }
  Memory.getBlob(it.id).then((blob) => {
    if (!blob) { toast?.('That file is no longer in this browser’s memory store.', 'warn'); return; }
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = it.title || it.id; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }).catch(() => toast?.('Couldn’t open that file from memory.', 'error'));
}

const GH = ({ children }) => <div className="group-h"><span>{children}</span></div>;

/** Legacy Inspector.memorySection + memoryAddRow + memoryAddForm. */
export function MemorySection({ targetType, targetId, ro, targetNode }) {
  const items = useMemoryQuery(() => Memory.list(targetType, targetId), [targetType, targetId]);
  const [expanded, setExpanded] = useState(null);
  const [adding, setAdding] = useState(null); // 'text' | 'link' | 'image' | 'pdf'
  useEffect(() => { setAdding(null); setExpanded(null); }, [targetType, targetId]);
  return <>
    <GH>Memory</GH>
    <div className="inset">
      {items === null ? <div className="empty-hint">Loading…</div> : !items.length ? <div className="empty-hint">No memory attached yet.</div> : null}
      {(items || []).map((it) => {
        const stale = targetNode && targetNode.statusChangedAt && targetNode.statusChangedAt > it.updatedAt;
        const activate = () => openMemoryItem(it, (id) => setExpanded((cur) => (cur === id ? null : id)));
        return <React.Fragment key={it.id}>
          <div className="conn-row" role="button" tabIndex={0} onClick={activate} onKeyDown={keyActivate(activate)}>
            <Icon name={Memory.ICONS[it.kind] || 'note'} className="sm" /><span>{it.title}</span>
            <span className="lbl">{it.kind}</span>
            {stale ? <span className="lbl" style={{ color: 'var(--orange)' }} title="The block’s status changed since this note was last updated">review?</span> : null}
            {!ro ? <button className="icon-btn" style={{ marginLeft: 'auto' }} aria-label="Delete memory item" title="Delete" onClick={(e) => { e.stopPropagation(); Memory.remove(it.id); }}><Icon name="trash" className="sm" /></button> : null}
          </div>
          {expanded === it.id && it.kind === 'text' ? <div className="ann-body" style={{ padding: '2px 10px 10px' }}>{it.body || ''}</div> : null}
        </React.Fragment>;
      })}
    </div>
    {ro ? null : adding ? <AddForm kind={adding} targetType={targetType} targetId={targetId} onDone={() => setAdding(null)} /> : <AddRow targetType={targetType} targetId={targetId} onPick={setAdding} />}
  </>;
}

function AddRow({ targetType, targetId, onPick }) {
  const { ui } = useEditor();
  const [over, setOver] = useState(false);
  return (
    <div className={`inset${over ? ' drop-target' : ''}`} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault(); setOver(false);
        collectDroppedFiles(e.dataTransfer).then((files) => {
          if (!files.length) return;
          Memory.bulkImportFiles(targetType, targetId, files).then((count) => ui.toast(`Imported ${count} of ${files.length} file${files.length === 1 ? '' : 's'} as memory.`, count ? 'ok' : 'warn'));
        });
      }}>
      {[['text', 'Text'], ['link', 'Link'], ['image', 'Image'], ['pdf', 'PDF']].map(([k, l]) => <button key={k} className="btn plain" type="button" onClick={() => onPick(k)}>{l}</button>)}
      <span className="help" style={{ width: '100%' }}>or drag files (or a folder) here</span>
    </div>
  );
}

function AddForm({ kind, targetType, targetId, onDone }) {
  const { ui } = useEditor();
  const first = useRef(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [url, setUrl] = useState('');
  const [fetchPage, setFetchPage] = useState(true);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  useEffect(() => { const r = requestAnimationFrame(() => first.current?.focus()); return () => cancelAnimationFrame(r); }, []);
  const cancel = <button className="btn" type="button" onClick={onDone}>Cancel</button>;
  const col = { display: 'flex', flexDirection: 'column', gap: 6 };
  if (kind === 'text') {
    const save = () => { if (!title.trim()) { first.current?.focus(); return; } Memory.addText(targetType, targetId, title, body).then(onDone); };
    return <div className="inset" style={col}>
      <input ref={first} className="field" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea className="field" rows={4} placeholder="Notes…" value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="row-btns">{cancel}<button className="btn primary" type="button" onClick={save}>Save</button></div>
    </div>;
  }
  if (kind === 'link') {
    const save = () => {
      if (!url.trim()) { first.current?.focus(); return; }
      if (!safeExternalUrl(url)) { ui.toast('Only web (http/https) and mailto links can be saved.', 'warn'); first.current?.focus(); return; }
      if (!fetchPage) { Memory.addLink(targetType, targetId, title, url).then(onDone); return; }
      setBusy(true);
      Memory.ingestUrl(targetType, targetId, url).then((res) => {
        if (!res.ok) ui.toast(`Saved the link, but couldn’t fetch its content (${res.error}). Likely blocked by the site’s CORS policy.`, 'warn');
        onDone();
      });
    };
    return <div className="inset" style={col}>
      <input className="field" placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <input ref={first} className="field" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
      <label className="check"><input type="checkbox" checked={fetchPage} onChange={(e) => setFetchPage(e.target.checked)} /><span>Fetch the page and save a text summary too<br /><span className="help">{busy ? 'Saving…' : ''}</span></span></label>
      <div className="row-btns">{cancel}<button className="btn primary" type="button" disabled={busy} onClick={save}>Save</button></div>
    </div>;
  }
  const add = () => { const f = fileRef.current?.files?.[0]; if (!f) { fileRef.current?.focus(); return; } Memory.addBlob(targetType, targetId, kind, f.name, f).then(onDone); };
  return <div className="inset" style={col}>
    <input ref={(el) => { fileRef.current = el; first.current = el; }} type="file" accept={kind === 'image' ? 'image/*' : 'application/pdf'} className="field" />
    <div className="row-btns">{cancel}<button className="btn primary" type="button" onClick={add}>Add</button></div>
  </div>;
}

/** Legacy Inspector.linkedMentionsSection — text notes elsewhere that mention this block. */
export function LinkedMentions({ graph, nodeId }) {
  const label = graph.nodes.find((n) => n.id === nodeId)?.label;
  const items = useMemoryQuery(() => Memory.findMentions(graph, nodeId), [nodeId, label]);
  const [expanded, setExpanded] = useState(null);
  if (!items || !items.length) return null;
  return <>
    <GH>{`Linked mentions (${items.length})`}</GH>
    <div className="inset">
      {items.map((it) => { const activate = () => openMemoryItem(it, (id) => setExpanded((cur) => (cur === id ? null : id))); return <React.Fragment key={it.id}>
        <div className="conn-row" role="button" tabIndex={0} onClick={activate} onKeyDown={keyActivate(activate)}><Icon name={Memory.ICONS[it.kind] || 'note'} className="sm" /><span>{it.title}</span></div>
        {expanded === it.id ? <div className="ann-body" style={{ padding: '2px 10px 10px' }}>{it.body || ''}</div> : null}
      </React.Fragment>; })}
    </div>
  </>;
}

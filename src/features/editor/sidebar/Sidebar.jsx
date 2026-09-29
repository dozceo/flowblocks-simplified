import React, { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { useEditor, timeAgo } from '../EditorContext.js';
import { useEditorStore } from '../state/useEditorStore.js';
import { Settings, useSettings } from '../settings.js';
import { fuzzy, index as gIndex } from '../../../core/graph/index.js';
import { ChatStore, renderMarkdown, subscribeAI, aiVersion } from '../ai/stores.js';
import { SHAPE_GLYPH } from '../icons.js';
import Icon from '../Icon.jsx';
import MermaidPane from './MermaidPane.jsx';
import { Memory } from '../memory/memory.js';
import { useMemoryQuery } from '../memory/MemoryUI.jsx';

/** Chat history and Rich Memory live in localStorage / IndexedDB; the project itself syncs. */
const DEVICE_ONLY = 'Stored in this browser only — it doesn’t sync to your account or other devices. “Export complete backup” keeps a copy.';
const TABS = [['structure', 'Structure'], ['mermaid', 'Mermaid'], ['modules', 'Modules'], ['versions', 'Versions'], ['memory', 'Memory'], ['chat', 'Chat']];

/** Legacy #sidebar: segmented tabs, a scrolling body, and a drag resizer (width persisted). */
export default function Sidebar({ hidden }) {
  const { ui } = useEditor();
  useSettings();
  const tab = Settings.get('sidebarTab') || 'structure';
  const ref = useRef(null);
  const onResize = (e) => {
    e.preventDefault();
    const rz = e.currentTarget; rz.classList.add('dragging'); rz.setPointerCapture(e.pointerId);
    const x0 = e.clientX, w0 = ref.current.offsetWidth;
    const root = rz.closest('.fb-editor');
    rz.onpointermove = (ev) => root.style.setProperty('--sidebar-w', `${Math.max(220, Math.min(560, w0 + ev.clientX - x0))}px`);
    rz.onpointerup = () => { rz.classList.remove('dragging'); rz.onpointermove = null; Settings.set('sidebarW', ref.current.offsetWidth); };
  };
  return (
    <aside className={`sidebar${hidden ? ' hidden' : ''}`} id="sidebar" aria-label="Navigator" ref={ref}>
      <div className="seg" id="side-tabs" role="tablist">
        {TABS.map(([k, l]) => <button key={k} role="tab" data-tab={k} aria-selected={tab === k ? 'true' : 'false'} onClick={() => ui.setSideTab(k)}>{l}</button>)}
      </div>
      <div className="side-body" id="side-body">
        {tab === 'mermaid' ? <MermaidPane /> : (
          <div id="side-dyn">
            {tab === 'structure' ? <StructureView /> : null}
            {tab === 'modules' ? <ModulesView /> : null}
            {tab === 'versions' ? <VersionsView /> : null}
            {tab === 'memory' ? <MemoryView /> : null}
            {tab === 'chat' ? <ChatView /> : null}
          </div>
        )}
      </div>
      <div className="resizer" id="resizer" aria-hidden="true" onPointerDown={onResize} />
    </aside>
  );
}

function useGraphState() {
  const { store } = useEditor();
  return useEditorStore(store, useCallback((s) => ({ graph: s.graph, rev: s.rev, selection: s.selection, mode: s.editorMode, preview: s.preview, compare: s.compare, versions: s.versions, headVersionId: s.headVersionId, canUndo: s.canUndo }), []));
}

/* ---------- Structure (filterable tree of groups, modules and blocks) ---------- */
function StructureView() {
  const { ui } = useEditor();
  const S = useGraphState();
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(() => new Set());
  const g = S.mode === 'preview' && S.preview ? S.preview.graph : S.graph;
  const idx = gIndex(g);
  const toggle = (key) => setOpen((cur) => { const n = new Set(cur); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const row = (n, flat, depth) => {
    const mod = idx.moduleByNode.get(n.id);
    const isOpen = mod && open.has(mod.id);
    const ann = g.notes.filter((x) => x.targetId === n.id).length;
    return (
      <li key={n.id} role="treeitem">
        <div className={`row${S.selection.nodes.has(n.id) ? ' sel' : ''}`} data-id={n.id} tabIndex={-1} onClick={() => ui.stage().reveal(n.id)} onDoubleClick={() => mod && ui.stage().goTo(mod.id)}>
          {mod && !flat ? <button className={`disc${isOpen ? ' open' : ''}`} aria-label={isOpen ? 'Collapse' : 'Expand'} onClick={(e) => { e.stopPropagation(); toggle(mod.id); }}><Icon name="chevR" className="sm" /></button> : <span className="disc" />}
          <span className="row-glyph"><Icon name={mod ? 'cube' : SHAPE_GLYPH[n.shape] || 'g_rect'} className="sm" /></span>
          <span className="name">{n.label}</span>
          {flat && n.parent ? <span className="muted">{idx.modules.get(n.parent)?.name || ''}</span> : ann ? <span className="muted">{ann} note{ann > 1 ? 's' : ''}</span> : null}
        </div>
        {mod && isOpen && !flat ? <ul className="kids" role="group">{build(mod.id, depth + 1)}</ul> : null}
      </li>
    );
  };
  const build = (ctx, depth) => {
    const out = [];
    const inGroup = new Set(g.groups.filter((x) => (x.parent || null) === ctx).flatMap((x) => x.nodeIds));
    for (const gr of g.groups.filter((x) => (x.parent || null) === ctx && !x.parentGroupId)) {
      const isOpen = !open.has('closed:' + gr.id);
      out.push(
        <li key={gr.id} role="treeitem" aria-expanded={isOpen ? 'true' : 'false'}>
          <div className="row" onClick={() => ui.selectGroup(gr.id)}>
            <button className={`disc${isOpen ? ' open' : ''}`} aria-label={isOpen ? 'Collapse' : 'Expand'} onClick={(e) => { e.stopPropagation(); toggle('closed:' + gr.id); }}><Icon name="chevR" className="sm" /></button>
            <span className="row-glyph"><Icon name="group" className="sm" /></span><span className="name">{gr.name}</span><span className="muted">{gr.nodeIds.length}</span>
          </div>
          {isOpen ? <ul className="kids" role="group">{gr.nodeIds.map((nid) => idx.nodes.get(nid)).filter(Boolean).map((n) => row(n, false, depth + 1))}</ul> : null}
        </li>
      );
    }
    for (const n of g.nodes) if ((n.parent || null) === ctx && !inGroup.has(n.id)) out.push(row(n, false, depth));
    return out;
  };
  const q = filter.trim();
  let items;
  if (q) {
    const hits = g.nodes.map((n) => ({ n, s: Math.max(fuzzy(q, n.label), fuzzy(q, (n.tags || []).join(' ')) * 0.8) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 60);
    items = hits.length ? hits.map(({ n }) => row(n, true, 0)) : [<li key="none" className="empty-hint">No blocks match.</li>];
  } else {
    items = build(null, 0);
    if (!g.nodes.length) items.push(<li key="empty" className="empty-hint">Blocks you add appear here.</li>);
  }
  return <>
    <div className="side-filter"><Icon name="search" className="sm" /><input className="field" type="search" placeholder="Filter blocks" aria-label="Filter blocks" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /></div>
    <div className="side-head"><h3>{`${g.nodes.length} blocks, ${g.edges.length} connections`}</h3></div>
    <ul className="tree" id="tree-root" role="tree">{items}</ul>
  </>;
}

/* ---------- Modules ---------- */
function ModulesView() {
  const { actions, ui } = useEditor();
  const S = useGraphState();
  const g = S.graph; const idx = gIndex(g); const live = S.mode === 'live';
  const A = (ic, lbl, fn) => <button className="icon-btn" title={lbl} aria-label={lbl} onClick={(e) => { e.stopPropagation(); fn(); }}><Icon name={ic} className="sm" /></button>;
  return <>
    <div className="side-head"><h3>Modules</h3><button className="btn plain" disabled={!S.selection.nodes.size || !live} onClick={() => actions.createModule()}>Create from selection</button></div>
    <div style={{ padding: '0 4px 8px', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      <button className="btn" disabled={!live || !g.modules.length} onClick={() => actions.collapseAllModules()}>Collapse all</button>
      <button className="btn" disabled={!live || !g.modules.length} onClick={() => actions.expandThisLevel()}>Expand this level</button>
      <button className="btn" disabled={!g.modules.length} onClick={() => ui.focusModule()}>Focus module</button>
    </div>
    {g.groups.length ? <div style={{ padding: '4px 4px 8px' }}><button className="btn primary block" style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }} disabled={!live} onClick={() => actions.convertAllGroupsToModules()}><Icon name="cube" className="sm" />{`Convert all ${g.groups.length} group${g.groups.length === 1 ? '' : 's'} to module${g.groups.length === 1 ? '' : 's'}`}</button></div> : null}
    {!g.modules.length ? <div className="empty-hint">Select several blocks and choose Create module to package them into one reusable unit. Double-click a module to open it.</div> : <>
      <div className="list-card">
        {g.modules.map((m) => {
          const mn = idx.nodes.get(m.nodeId); if (!mn) return null;
          const kids = g.nodes.filter((n) => n.parent === m.id).length;
          const parent = mn.parent ? idx.modules.get(mn.parent) : null;
          const src = m.sourceModuleId ? idx.modules.get(m.sourceModuleId) : null;
          return (
            <div key={m.id} className={`li${S.selection.nodes.has(m.nodeId) ? ' sel' : ''}`} onClick={() => ui.stage().reveal(m.nodeId)} onDoubleClick={() => ui.stage().goTo(m.id)}>
              <span className="row-glyph" style={{ color: 'var(--accent)' }}><Icon name="cube" /></span>
              <div className="li-main"><div className="li-title">{m.name}</div><div className="li-sub">{`${kids} block${kids === 1 ? '' : 's'}${parent ? `, inside ${parent.name}` : ''}${src ? `, copy of ${src.name}` : ''}`}</div></div>
              <div className="li-actions">
                {A('enter', 'Open module', () => ui.stage().goTo(m.id))}
                {A(m.collapsed ? 'expand' : 'collapse', m.collapsed ? 'Expand in place' : 'Collapse', () => actions.setModuleCollapsed(m.id, !m.collapsed))}
                {A('duplicate', 'Duplicate as detached copy', () => { ui.select([m.nodeId]); actions.duplicateSelection(); })}
              </div>
            </div>
          );
        })}
      </div>
      <p className="help" style={{ margin: '0 8px' }}>Copies are detached for now. Each module keeps a source reference and version number so linked instances can be added later.</p>
    </>}
  </>;
}

/* ---------- Versions timeline ---------- */
function VersionsView() {
  const { actions, ui } = useEditor();
  const S = useGraphState();
  const [showAuto, setShowAuto] = useState(false);
  const previewing = S.mode === 'preview' && S.preview ? S.preview.version.id : null;
  const vs = S.versions.slice().reverse().filter((v) => showAuto || !v.auto);
  const autos = S.versions.filter((v) => v.auto).length;
  return <>
    <div style={{ padding: '4px 4px 10px', display: 'flex', gap: 6 }}>
      <button className="btn primary" style={{ flex: 1 }} disabled={S.mode !== 'live'} onClick={() => ui.openSheet('saveVersion')}><Icon name="bookmark" className="sm" />Save version</button>
      <button className="btn" disabled={!S.versions.length} onClick={() => ui.openSheet('compare')}>Compare</button>
    </div>
    <ul className="timeline">
      <li className={`tl-item current${!previewing ? ' sel' : ''}`} onClick={() => actions.exitMode()}>
        <span className="tl-dot" /><div className="tl-main"><div className="tl-name">Current</div><div className="tl-desc">{S.canUndo ? 'Unsaved edits since the last version' : 'Working copy'}</div></div>
      </li>
      {vs.map((v) => {
        const notes = S.graph.notes.filter((n) => n.targetType === 'version' && n.targetId === v.id).length;
        return (
          <li key={v.id} className={`tl-item${v.auto ? ' auto' : ''}${v.id === S.headVersionId ? ' head' : ''}${previewing === v.id ? ' sel' : ''}`} tabIndex={0} role="button" aria-label={`Preview ${v.name}`}
            onClick={() => actions.previewVersion(v.id)} onKeyDown={(e) => { if (e.key === 'Enter') actions.previewVersion(v.id); }}>
            <span className="tl-dot" />
            <div className="tl-main"><div className="tl-name">{v.name}</div>{v.description ? <div className="tl-desc">{v.description}</div> : null}
              <div className="tl-time">{`${timeAgo(v.timestamp)}${v.id === S.headVersionId ? ', latest saved' : ''}${notes ? `, ${notes} note${notes > 1 ? 's' : ''}` : ''}`}</div></div>
          </li>
        );
      })}
    </ul>
    {!S.versions.filter((v) => !v.auto).length ? <p className="empty-hint">Save a version to mark a milestone. FlowBlocks also snapshots automatically before AI changes and restores.</p> : null}
    {autos ? <label className="check" style={{ margin: '10px 8px' }}><input type="checkbox" checked={showAuto} onChange={(e) => setShowAuto(e.target.checked)} />{`Show ${autos} automatic snapshot${autos > 1 ? 's' : ''}`}</label> : null}
  </>;
}

/* ---------- Memory (legacy memoryTabView: every memory item in this browser, searchable) ---------- */
function MemoryView() {
  const { store, ui } = useEditor();
  const S = useGraphState();
  const [query, setQuery] = useState('');
  const [semantic, setSemantic] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const items = useMemoryQuery(() => {
    const q = query.trim();
    const run = !q ? Memory.listAll()
      : semantic ? Memory.searchSimilar(q, { k: 12 }).then((hits) => Promise.all(hits.map((x) => Memory.get(x.memoryId)))).then((r) => r.filter(Boolean))
        : Memory.search(q);
    return run.then((r) => r.slice().sort((a, b) => b.updatedAt - a.updatedAt));
  }, [query, semantic]);
  const ctx = store.getState().context.activeModuleId;
  const scopeKey = S.selection.nodes.size ? null : ctx ? `module-${ctx}` : 'project';
  const list = items || [];
  return <>
    <div className="side-filter"><Icon name="search" className="sm" /><input className="field" type="search" placeholder="Search all memory…" aria-label="Search memory" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
    <label className="check" style={{ margin: '4px 12px 0', fontSize: '11.5px' }}><input type="checkbox" checked={semantic} onChange={(e) => setSemantic(e.target.checked)} /><span>Semantic search<span className="help"> — meaning-based, slower on first use (loads a local model)</span></span></label>
    <div className="side-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      <h3>{items === null ? 'Project memory' : `${list.length} memory item${list.length === 1 ? '' : 's'}`}</h3>
      <button className="btn plain" type="button" style={{ height: 22, fontSize: 11 }} disabled={!scopeKey || refreshing}
        title={scopeKey ? 'Regenerate the AI summary Ask/Plan/Build use for the current scope' : 'Select a module or go to the project root first'}
        onClick={() => { setRefreshing(true); Memory.refreshSummary(store.getState().graph, scopeKey).then(() => { setRefreshing(false); ui.toast('Brain summary refreshed.', 'ok'); }); }}>{refreshing ? 'Refreshing…' : 'Refresh brain'}</button>
    </div>
    <ul className="tree" role="list">
      {items === null ? <li className="empty-hint">Loading…</li> : !list.length ? <li className="empty-hint">{query.trim() ? 'No matches.' : 'No memory saved yet. Attach notes, links, images or PDFs from any block’s Inspector panel.'}</li> : null}
      {list.map((it) => <li key={it.id} role="listitem"><div className="row" onClick={() => ui.revealMemoryTarget(it)}><span className="row-glyph"><Icon name={Memory.ICONS[it.kind] || 'note'} className="sm" /></span><span className="name">{it.title}</span><span className="muted">{it.kind}</span></div></li>)}
    </ul>
    <p className="help" style={{ margin: '8px 12px' }}>{DEVICE_ONLY}</p>
  </>;
}

/* ---------- Chat (mirror of the AI dock's conversation) ---------- */
function ChatView() {
  const { ui } = useEditor();
  useSyncExternalStore(subscribeAI, aiVersion, aiVersion);
  const pid = ui.projectId();
  const msgs = ChatStore.messages(pid);
  const ref = useRef(null);
  React.useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; }, [msgs.length]);
  return (
    <div className="side-chat">
      <div className="side-chat-head"><h4>AI Conversation</h4><button className="icon-btn" aria-label="Clear chat" title="Clear history" onClick={() => { ChatStore.clear(pid); ui.toast('Chat cleared.'); }}><Icon name="trash" className="sm" /></button></div>
      <div className="side-chat-thread" id="side-chat-body" ref={ref}>
        {!msgs.length ? <div className="ai-thread-empty" style={{ padding: '32px 16px' }}>No chat history yet.<br /><span className="help">Ask the AI anything from the dock below.</span></div>
          : msgs.map((m) => (
            <div key={m.id} className={`side-msg ${m.role === 'user' ? 'user' : 'model'}`}>
              {m.role === 'user' ? m.text : <div dangerouslySetInnerHTML={{ __html: renderMarkdown(m.text) }} />}
              <span className="side-msg-time">{new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
          ))}
      </div>
      <p className="help" style={{ margin: '8px 12px' }}>{DEVICE_ONLY}</p>
    </div>
  );
}

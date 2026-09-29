import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useEditor, MOD } from './EditorContext.js';
import { Settings, useSettings } from './settings.js';
import { diff, diffSummary, EXAMPLE, fuzzy, generateStress, index as gIndex, parseMermaid, searchNodes } from '../../core/graph/index.js';
import { nextVersionName } from './state/versions.js';
import { generate, generateMermaid } from '../../services/aiService.js';
import { MemoryStore, ChatStore, aiVersion, subscribeAI } from './ai/stores.js';
import { SHAPE_GLYPH } from './icons.js';
import Icon from './Icon.jsx';

/** A native <dialog> opened modally while `open` is true — the legacy palette/sheet mechanism
 * (focus trap, Escape, ::backdrop all come from the platform). */
function useModal(open, onClose) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current; if (!d) return undefined;
    const onCancel = (e) => { e.preventDefault(); onClose(); };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);
  return ref;
}

/* ============================ Command palette ============================ */
export function Palette({ open, searchOnly, onClose }) {
  const { store, actions, ui } = useEditor();
  const ref = useModal(open, onClose);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const inRef = useRef(null), listRef = useRef(null);
  useEffect(() => { if (open) { setQ(''); setActive(0); requestAnimationFrame(() => inRef.current?.focus()); } }, [open, searchOnly]);

  const items = useMemo(() => {
    if (!open) return [];
    const st = store.getState(); const live = st.editorMode === 'live'; const sel = st.selection;
    const stage = ui.stage(); const v3d = ui.v3d;
    const cmds = searchOnly ? [] : [
      { label: 'Add block', icon: 'plus', kbd: 'N', run: () => stage.addBlockCenter(), ok: live },
      { label: 'Add note', icon: 'note', run: () => ui.startAnnotation('note'), ok: live },
      { label: 'Add decision', icon: 'note', run: () => ui.startAnnotation('decision'), ok: live },
      { label: 'Create module from selection', icon: 'cube', kbd: `⌥${MOD}G`, run: () => actions.createModule(), ok: live && sel.nodes.size > 0 },
      { label: 'Create group from selection', icon: 'group', kbd: `${MOD}G`, run: () => ui.createGroup(), ok: live && sel.nodes.size > 0 },
      { label: 'Convert all groups to modules', icon: 'cube', run: () => actions.convertAllGroupsToModules(), ok: live && st.graph.groups.length > 0 },
      { label: 'Auto layout', icon: 'layout', kbd: '⇧A', run: () => stage.autoLayout(), ok: live },
      { label: 'Layout: Smart Auto', icon: 'layout', run: () => stage.autoLayout(null, { algorithm: 'smart' }), ok: live },
      { label: 'Layout: Layered Flow', icon: 'layout', run: () => stage.autoLayout(null, { algorithm: 'layered' }), ok: live },
      { label: 'Layout: Compact Tree', icon: 'layout', run: () => stage.autoLayout(null, { algorithm: 'tree' }), ok: live },
      { label: 'Layout: Radial from selection', icon: 'layout', run: () => stage.autoLayout(null, { algorithm: 'radial' }), ok: live },
      { label: 'Layout: Swimlanes by owner', icon: 'layout', run: () => stage.autoLayout(null, { algorithm: 'swimlanes', laneField: 'owner' }), ok: live },
      { label: 'Layout: Module overview', icon: 'layout', run: () => stage.autoLayout(null, { algorithm: 'modules' }), ok: live },
      { label: 'Layout: Clustered network', icon: 'layout', run: () => stage.autoLayout(null, { algorithm: 'cluster' }), ok: live },
      { label: 'Layout: Grid / pack', icon: 'layout', run: () => stage.autoLayout(null, { algorithm: 'pack' }), ok: live },
      { label: 'Cancel running layout', icon: 'x', run: () => stage.cancelLayout(), ok: live },
      { label: 'Collapse all modules', icon: 'collapse', run: () => actions.collapseAllModules(), ok: live },
      { label: 'Expand this level', icon: 'expand', run: () => actions.expandThisLevel(), ok: live },
      { label: 'Focus this module', icon: 'fit', run: () => ui.focusModule(), ok: true },
      { label: 'Convert selected group to module', icon: 'cube', run: () => sel.group && actions.convertGroupToModule(sel.group), ok: live && !!sel.group },
      { label: 'Stress demo: 200 branching', icon: 'wand', run: () => ui.generateStress('branch', 200), ok: live && import.meta.env.DEV },
      { label: 'Stress: 2,000 chain', icon: 'wand', run: () => ui.generateStress('chain', 2000), ok: live && import.meta.env.DEV },
      { label: 'Stress: 2,000 branching', icon: 'wand', run: () => ui.generateStress('branch', 2000), ok: live && import.meta.env.DEV },
      { label: 'Stress: 5,000 mixed', icon: 'wand', run: () => ui.generateStress('mixed', 5000), ok: live && import.meta.env.DEV },
      { label: 'Stress: 10,000 chain', icon: 'wand', run: () => ui.generateStress('chain', 10000), ok: live && import.meta.env.DEV },
      { label: 'Stress: 10,000 modular', icon: 'wand', run: () => ui.generateStress('modules', 10000), ok: live && import.meta.env.DEV },
      { label: 'Toggle magnetic repulsion', icon: 'magnet', kbd: 'M', run: () => ui.toggleMagnetic(), ok: true },
      { label: 'Declutter / Repel overlapping blocks', icon: 'magnet', kbd: '⇧M', run: () => stage.declutter(), ok: live },
      { label: 'Scale selected blocks up', icon: 'scale', kbd: ']', run: () => actions.scaleSelection(1.15), ok: live && sel.nodes.size > 0 },
      { label: 'Scale selected blocks down', icon: 'scale', kbd: '[', run: () => actions.scaleSelection(0.85), ok: live && sel.nodes.size > 0 },
      { label: 'Reset selected block scale (100%)', icon: 'scale', kbd: '0', run: () => actions.scaleSelection(1, true), ok: live && sel.nodes.size > 0 },
      { label: 'Expand diagram spacing (1.25x)', icon: 'expand', run: () => actions.scaleDiagram(1.25), ok: live },
      { label: 'Compact diagram spacing (0.8x)', icon: 'collapse', run: () => actions.scaleDiagram(0.8), ok: live },
      { label: 'Toggle Edit / Resize Mode', icon: 'wand', kbd: 'E', run: () => ui.toggleEditMode(), ok: live },
      { label: 'Layout left to right', icon: 'layout', run: () => stage.autoLayout('LR'), ok: live },
      { label: 'Layout top to bottom', icon: 'layout', run: () => stage.autoLayout('TB'), ok: live },
      { label: 'Arrow style: Adaptive straight', icon: 'wand', run: () => ui.setArrowStyle('straight'), ok: true },
      { label: 'Arrow style: Curved', icon: 'wand', run: () => ui.setArrowStyle('curved'), ok: true },
      { label: 'Toggle arrow style (Curved / Straight)', icon: 'wand', run: () => ui.setArrowStyle((st.graph.board.arrowStyle || 'curved') === 'straight' ? 'curved' : 'straight'), ok: true },
      { label: 'Fit to screen', icon: 'fit', kbd: '⇧1', run: () => stage.fit(true), ok: true },
      { label: 'Import Mermaid', icon: 'code', run: () => ui.openSheet('importMermaid'), ok: true },
      { label: 'Export Mermaid', icon: 'share', run: () => ui.downloadMermaid(), ok: true },
      { label: 'Copy Mermaid', icon: 'duplicate', run: () => ui.copyMermaid(), ok: true },
      { label: 'Export SVG', icon: 'share', run: () => ui.exportSVG(), ok: true },
      { label: 'Export PNG', icon: 'share', run: () => ui.exportPNG(), ok: true },
      { label: v3d.on ? 'Back to 2D view' : 'Open 3D view', icon: 'cube', kbd: 'D', run: () => v3d.toggle(), ok: true },
      { label: 'Depth: Flat', icon: 'cube', kbd: '1', run: () => v3d.setMode('flat'), ok: v3d.on },
      { label: 'Depth: Layers (by type, group, tag or flow)', icon: 'cube', kbd: '2', run: () => v3d.setMode('layers'), ok: v3d.on },
      { label: 'Depth: Impact (blast radius of selection)', icon: 'cube', kbd: '3', run: () => v3d.setMode('impact'), ok: v3d.on },
      { label: 'Depth: Diff (compare / AI plan)', icon: 'cube', kbd: '4', run: () => v3d.setMode('diff'), ok: v3d.on },
      { label: 'Toggle 3D flow motion', icon: 'sparkle', kbd: 'P', run: () => v3d.toggleMotion(), ok: v3d.on },
      { label: '3D atmosphere: Off', icon: 'cube', run: () => v3d.setAtmosphere('off'), ok: v3d.on },
      { label: '3D atmosphere: Calm', icon: 'cube', run: () => v3d.setAtmosphere('calm'), ok: v3d.on },
      { label: '3D atmosphere: Rich', icon: 'cube', run: () => v3d.setAtmosphere('rich'), ok: v3d.on },
      { label: 'Toggle 3D idle orbit', icon: 'cube', run: () => v3d.toggleOrbit(), ok: v3d.on },
      { label: 'Export 3D snapshot (PNG)', icon: 'share', run: () => v3d.snapshot(), ok: v3d.on },
      { label: 'Export 3D model (GLB)', icon: 'share', run: () => v3d.exportGLB(), ok: v3d.on },
      { label: 'Export GraphIR JSON', icon: 'share', run: () => ui.exportJSON(), ok: true },
      { label: 'Export complete backup (JSON)', icon: 'share', run: () => ui.exportCompleteJSON(), ok: true },
      { label: 'Restore complete backup (JSON)', icon: 'upload', run: () => ui.restoreCompleteBackup(), ok: true },
      { label: 'Save version', icon: 'bookmark', kbd: `${MOD}S`, run: () => ui.openSheet('saveVersion'), ok: live },
      { label: 'Compare versions', icon: 'compare', run: () => ui.openSheet('compare'), ok: st.versions.length > 0 },
      { label: 'Ask AI', icon: 'sparkle', kbd: `${MOD}J`, run: () => { ui.ai()?.setMode('ask'); ui.focusAI(); }, ok: true },
      { label: 'Explain selection', icon: 'sparkle', run: () => ui.aiQuick('explain'), ok: sel.nodes.size > 0 },
      { label: 'Improve diagram', icon: 'wand', run: () => ui.aiRun('plan', 'Improve this diagram: clarify names, label important connections, and add missing failure paths. Keep it minimal.'), ok: live },
      { label: 'Find problems', icon: 'sparkle', run: () => ui.aiQuick('problems'), ok: true },
      { label: 'Generate with AI', icon: 'sparkle', run: () => ui.openSheet('generate'), ok: live },
      { label: 'Increase canvas font size', icon: 'wand', kbd: '⇧]', run: () => ui.stepFontSize(1), ok: true },
      { label: 'Decrease canvas font size', icon: 'wand', kbd: '⇧[', run: () => ui.stepFontSize(-1), ok: true },
      { label: 'Reset canvas font size (13px)', icon: 'wand', run: () => { Settings.set('canvasFontSize', 13); ui.toast('Canvas font reset to 13px'); }, ok: true },
      ...['auto', 'left', 'center', 'right', 'justify'].map((a) => ({ label: `Canvas text alignment: ${a[0].toUpperCase() + a.slice(1)}`, icon: 'align', run: () => { Settings.set('canvasFontAlign', a); ui.toast(`Canvas text alignment: ${a[0].toUpperCase() + a.slice(1)}`); }, ok: true })),
      { label: 'Align selected text: Auto', icon: 'align', run: () => ui.openMenu(document.body, ui.alignMenuItems([...sel.nodes])), ok: live && sel.nodes.size > 0 },
      { label: 'Align selected text: Center', icon: 'align', run: () => actions.editNodes('Align center', [...sel.nodes], (x) => { x.align = 'center'; }), ok: live && sel.nodes.size > 0 },
      { label: 'Align selected text: Left', icon: 'align', run: () => actions.editNodes('Align left', [...sel.nodes], (x) => { x.align = 'left'; }), ok: live && sel.nodes.size > 0 },
      { label: 'Open AI chat in sidebar', icon: 'sparkle', run: () => { ui.showSidebar(true); ui.setSideTab('chat'); }, ok: true },
      { label: 'Clear AI chat history', icon: 'trash', run: () => { ChatStore.clear(ui.projectId()); ui.toast('Chat history cleared.'); }, ok: true },
      { label: 'Manage AI memory', icon: 'sparkle', run: () => ui.openSheet('settings'), ok: true },
      { label: 'Keyboard shortcuts', icon: 'more', run: () => ui.openSheet('shortcuts'), ok: true },
      { label: 'Settings', icon: 'gear', run: () => ui.openSheet('settings'), ok: true },
      { label: 'Admin & Security', icon: 'lock', run: () => ui.openSheet('adminSecurity'), ok: true },
      { label: 'All projects', icon: 'home', run: () => ui.home(), ok: true }
    ].filter((c) => c.ok);
    const query = q.trim();
    const scored = cmds.map((c) => ({ ...c, s: fuzzy(query, c.label) })).filter((c) => c.s > 0).sort((a, b) => (query ? b.s - a.s : 0)).slice(0, query ? 6 : 12).map((c) => ({ ...c, section: 'Commands' }));
    if (!query) return scored;
    const g = st.graph; const idx = gIndex(g); const res = [];
    for (const r of searchNodes(g, query)) res.push({ s: r.s, label: r.node.label, icon: r.isMod ? 'cube' : SHAPE_GLYPH[r.node.shape] || 'g_rect', sub: r.sub, section: r.isMod ? 'Modules' : 'Blocks', run: () => stage.reveal(r.node.id) });
    for (const nt of g.notes) {
      const s = Math.max(fuzzy(query, nt.title), fuzzy(query, nt.body) * 0.5);
      if (s > 0) res.push({ s: s * 0.9, label: nt.title, icon: 'note', sub: nt.targetId ? idx.nodes.get(nt.targetId)?.label || '' : 'System', section: 'Notes', run: () => { if (nt.targetId && idx.nodes.has(nt.targetId)) stage.reveal(nt.targetId); else if (nt.targetType === 'edge') stage.selectEdge(nt.targetId); else store.clearSelection(); } });
    }
    res.sort((a, b) => b.s - a.s);
    return [...res.slice(0, 10), ...scored];
  }, [open, searchOnly, q, store, actions, ui]);

  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => { listRef.current?.querySelector(`.pal-item[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active]);
  const run = (i) => { const it = items[i]; if (!it) return; onClose(); setTimeout(() => it.run(), 0); };
  let sec = '';
  return (
    <dialog id="palette" className="palette" aria-label="Command palette" ref={ref} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open ? <div className="palette-box">
        <div className="palette-in">
          <Icon name="search" />
          <input ref={inRef} id="pal-input" autoComplete="off" spellCheck={false} aria-label="Command or search" role="combobox" aria-controls="pal-list" aria-expanded="true"
            placeholder={searchOnly ? 'Search blocks, modules, notes and tags' : 'Type a command or search'} value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
              if (e.key === 'Enter') { e.preventDefault(); run(active); }
              if (e.key === 'Escape') { e.preventDefault(); onClose(); }
            }} />
        </div>
        <div className="palette-list" id="pal-list" role="listbox" ref={listRef}>
          {items.map((it, i) => {
            const head = it.section !== sec ? (sec = it.section, <div key={`s-${it.section}`} className="pal-sec">{it.section}</div>) : null;
            return <React.Fragment key={`${it.section}-${it.label}-${i}`}>{head}
              <div className={`pal-item${i === active ? ' active' : ''}`} role="option" aria-selected={i === active} data-i={i} onPointerMove={() => setActive(i)} onClick={() => run(i)}>
                <span className="pi-icon"><Icon name={it.icon} className="sm" /></span><span>{it.label}</span>
                {it.sub ? <span className="pi-sub">{it.sub}</span> : null}
                {it.kbd ? <span className="kbd" style={{ marginLeft: it.sub ? 8 : 'auto' }}>{it.kbd}</span> : null}
              </div>
            </React.Fragment>;
          })}
          {!items.length ? <div className="empty-hint">{q.trim() ? 'No matches.' : 'Start typing to search.'}</div> : null}
        </div>
      </div> : null}
    </dialog>
  );
}

/* ============================ Sheets ============================ */
export function SheetHost({ sheet, onClose }) {
  const ref = useModal(!!sheet, onClose);
  // Legacy Sheets.open: focus the body's [autofocus] or first input/textarea/button shortly after opening.
  useEffect(() => {
    if (!sheet) return undefined;
    const t = setTimeout(() => {
      const body = ref.current?.querySelector('.sheet-body'); if (!body) return; const a = document.activeElement; if (a && a !== body && body.contains(a)) return;
      const f = body.querySelector('[autofocus]') || body.querySelector('input, textarea, button'); if (f) f.focus();
    }, 30);
    return () => clearTimeout(t);
  }, [sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  let content = null;
  if (sheet) {
    const K = { saveVersion: SaveVersionSheet, compare: CompareSheet, importMermaid: ImportMermaidSheet, generate: GenerateSheet, shortcuts: ShortcutsSheet, settings: SettingsSheet, prompt: PromptSheet, adminSecurity: AdminSecuritySheet }[sheet.kind];
    content = K ? <K {...sheet} onClose={onClose} /> : null;
  }
  return (
    <dialog id="sheet" className={`sheet${sheet?.wide || sheet?.kind === 'importMermaid' ? ' wide' : ''}`} ref={ref} aria-labelledby="sheet-title"
      onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {content}
    </dialog>
  );
}
function Box({ title, sub, children, foot }) {
  return (
    <div className="sheet-box" role="document">
      <div className="sheet-head"><h3 id="sheet-title">{title}</h3>{sub ? <p>{sub}</p> : null}</div>
      <div className="sheet-body">{children}</div>
      {foot ? <div className="sheet-foot">{foot}</div> : null}
    </div>
  );
}
/** Legacy Sheets.adminSecurity in hosted (external) mode: there is no personal key vault — AI runs
 * through the managed gateway on every plan. */
function AdminSecuritySheet({ message, after, onClose }) {
  return <Box title="AI is included with your plan" sub={message && !/Gemini API key/i.test(message) ? message : undefined}
    foot={<button className="btn primary" onClick={() => { onClose(); if (after) after(); }}>Got it</button>}>
    <p className="help">FlowBlocks AI (Ask, Plan, Build) runs through a managed server — there is no personal API key to add, store, or protect on this device.</p>
  </Box>;
}
function useAutofocus() { const r = useRef(null); useEffect(() => { const t = setTimeout(() => { r.current?.focus(); r.current?.select?.(); }, 30); return () => clearTimeout(t); }, []); return r; }

function SaveVersionSheet({ onClose }) {
  const { store, ui } = useEditor();
  const st = store.getState();
  const [name, setName] = useState(nextVersionName(st.versions));
  const [desc, setDesc] = useState('');
  const ref = useAutofocus();
  const last = st.versions.filter((v) => !v.auto).pop();
  const summary = last ? diffSummary(last.snapshot, st.graph, diff(last.snapshot, st.graph)) : 'First saved version of this system.';
  const save = () => { const v = store.saveVersion(name.trim() || nextVersionName(store.getState().versions), desc.trim()); if (!v) return; onClose(); ui.toast(`Saved ${v.name}`, 'ok'); ui.setSideTab('versions'); ui.track('version_saved'); };
  return <Box title="Save version" sub="A complete snapshot you can preview, compare and restore."
    foot={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save version</button></>}>
    <div><label className="lbl">Name</label><input ref={ref} className="field" value={name} aria-label="Version name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} /></div>
    <div><label className="lbl">Description</label><textarea className="field" rows={3} placeholder="What changed, e.g. Separated teacher and student APIs" aria-label="Description" value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
    <div className="diff-summary"><b>{last ? `Since ${last.name}: ` : ''}</b>{summary}</div>
  </Box>;
}
function CompareSheet({ preA, onClose }) {
  const { store, actions, ui } = useEditor();
  const named = store.getState().versions.slice().reverse();
  const opts = [['current', 'Current'], ...named.map((v) => [v.id, `${v.name}${v.auto ? ' (auto)' : ''}`])];
  const [a, setA] = useState(preA || named[0]?.id || 'current');
  const [b, setB] = useState('current');
  const sel = (val, set, lbl) => <select className="field" aria-label={lbl} value={val} onChange={(e) => set(e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  return <Box title="Compare versions" sub="Differences are calculated locally from the graph structure."
    foot={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => { if (a === b) { ui.toast('Pick two different versions.'); return; } onClose(); actions.startCompare(a, b); }}>Compare</button></>}>
    <div className="compare-grid"><div><label className="lbl">From</label>{sel(a, setA, 'From')}</div><div><label className="lbl">To</label>{sel(b, setB, 'To')}</div></div>
  </Box>;
}
function ImportMermaidSheet({ onClose }) {
  const { actions, ui } = useEditor();
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const ref = useAutofocus(); const file = useRef(null);
  const go = () => { const r = parseMermaid(text); if (!r.graph) { setErr(r.errors[0].msg); return; } onClose(); actions.importMermaid(text); ui.afterImport(); };
  return <Box title="Import Mermaid" sub="Replaces the current system. An automatic snapshot is saved first."
    foot={<><button className="btn" onClick={() => file.current.click()}><Icon name="upload" className="sm" />Open file…</button><button className="btn plain" onClick={() => setText(EXAMPLE)}>Load example</button><span className="grow" /><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={go}>Import</button></>}>
    <textarea ref={ref} className="field mono" placeholder={EXAMPLE} spellCheck={false} aria-label="Mermaid source" value={text} onChange={(e) => setText(e.target.value)} />
    <div className="help" style={{ color: 'var(--red)' }}>{err}</div>
    <input ref={file} type="file" accept=".mmd,.mermaid,.md,.txt,.json" className="hidden" onChange={async (e) => { const f = e.target.files[0]; if (!f) return; const t = await f.text(); if (/\.json$/i.test(f.name)) { onClose(); ui.importJSON(t); } else setText(t); }} />
  </Box>;
}
function GenerateSheet({ onClose }) {
  const { actions, ui } = useEditor();
  const [text, setText] = useState(''); const [status, setStatus] = useState(''); const [busy, setBusy] = useState(false); const [bad, setBad] = useState(false);
  const ref = useAutofocus();
  const go = async () => {
    if (!text.trim()) { ref.current.focus(); return; }
    setBusy(true); setStatus('Generating…'); setBad(false);
    try {
      const src = await generateMermaid(text.trim());
      const r = parseMermaid(src);
      if (!r.graph || !r.graph.nodes.length) throw new Error('The AI did not return a usable flowchart. Try describing the system differently.');
      onClose(); actions.importMermaid(src); ui.afterImport();
    } catch (e) { setStatus(e.message); setBad(true); setBusy(false); }
  };
  return <Box title="Describe with AI" sub="The AI drafts a flowchart. You can edit everything afterwards."
    foot={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={go}>Generate</button></>}>
    <textarea ref={ref} className="field" rows={4} placeholder="Authentication service with login, JWT tokens, Redis sessions and PostgreSQL." aria-label="Describe the system" value={text} onChange={(e) => setText(e.target.value)} />
    <div className="help" style={bad ? { color: 'var(--red)' } : undefined}>{status}</div>
  </Box>;
}
function PromptSheet({ title, value, placeholder, resolve, onClose }) {
  const [v, setV] = useState(value || ''); const ref = useAutofocus();
  const ok = () => { onClose(); resolve(v.trim() || null); };
  useEffect(() => () => resolve(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  return <Box title={title} foot={<><button className="btn" onClick={() => { onClose(); resolve(null); }}>Cancel</button><button className="btn primary" onClick={ok}>OK</button></>}>
    <input ref={ref} className="field" type="text" value={v} placeholder={placeholder || ''} aria-label={title} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') ok(); }} />
  </Box>;
}
const SHORTCUTS = [
  ['Command palette', `${MOD}K or /`], ['Search blocks', `${MOD}F`], ['Undo / Redo', `${MOD}Z / ⇧${MOD}Z`], ['Add block', 'N or double-click canvas'],
  ['Add connected block', 'Tab'], ['Rename', 'Return'], ['Duplicate', `${MOD}D`], ['Delete', '⌫'], ['Group', `${MOD}G`], ['Create module', `⌥${MOD}G`],
  ['Auto layout', '⇧A'], ['Toggle Magnetic Repulsion', 'M'], ['Declutter / Repel blocks', '⇧M'], ['Scale block up / down', '[ / ] or Alt + Wheel'],
  ['Reset block scale (100%)', '0'], ['Edit / Resize mode', 'E'], ['Proportional corner resize', '⇧ + Drag handle'], ['Save version', `${MOD}S`], ['Ask AI', `${MOD}J`],
  ['Fit to screen', '⇧1'], ['Zoom', `${MOD}+ / ${MOD}−, or pinch`], ['Pan', 'Scroll, or hold Space and drag'], ['Nudge', 'Arrow keys (⇧ for 40px)'], ['Up one level', 'Esc'],
  ['3D view (classic editor)', 'D']
];
function ShortcutsSheet({ onClose }) {
  return <Box title="Keyboard shortcuts" foot={<button className="btn primary" onClick={onClose}>Done</button>}>
    <div className="inset">{SHORTCUTS.map(([a, b]) => <div key={a} className="row"><span className="val">{a}</span><span className="kbd">{b}</span></div>)}</div>
  </Box>;
}
function Seg({ options, value, onPick }) {
  return <div className="seg" role="group">{options.map(([v, l]) => <button key={v} aria-pressed={v === value ? 'true' : 'false'} onClick={() => { if (v !== value) onPick(v); }}>{l}</button>)}</div>;
}
function SettingsSheet({ onClose }) {
  const { actions, ui } = useEditor();
  useSettings();
  useSyncExternalStore(subscribeAI, aiVersion, aiVersion);
  const pid = ui.projectId();
  const fs = Number(Settings.get('canvasFontSize')) || 13;
  const [mem, setMem] = useState(''); const [scope, setScope] = useState('global');
  const facts = MemoryStore.allFacts(pid); const projIds = new Set(MemoryStore.projectFacts(pid).map((f) => f.id));
  const sep = { marginTop: 14, paddingTop: 12, borderTop: '0.5px solid var(--sep)' };
  const [test, setTest] = useState(null); // { text, color }
  const runTest = async () => {
    setTest({ text: 'Testing…' });
    try { await generate({ prompt: 'Reply with the single word: ok', temperature: 0 }); setTest({ text: 'Connected to FlowBlocks AI.', color: 'var(--green)' }); }
    catch (err) { setTest({ text: err.message, color: 'var(--red)' }); }
  };
  return <Box title="Settings" foot={<><button className="btn" onClick={runTest}>Test connection</button><span className="grow" /><button className="btn primary" onClick={() => { onClose(); ui.toast('Settings saved', 'ok'); }}>Done</button></>}>
    <div><label className="lbl">Appearance</label><Seg options={[['system', 'Automatic'], ['light', 'Light'], ['dark', 'Dark']]} value={Settings.get('theme')} onPick={(v) => Settings.set('theme', v)} /></div>
    <div style={{ marginTop: 10 }}><label className="lbl">Interface text size</label><Seg options={[['12', '12px Small'], ['13', '13px Default'], ['14', '14px Medium'], ['15', '15px Large']]} value={String(Number(Settings.get('uiFontSize')) || 13)} onPick={(v) => Settings.set('uiFontSize', Number(v))} /></div>
    <div style={sep}>
      <label className="lbl">Canvas Font Size</label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <input type="range" min="9" max="48" step="1" value={fs} style={{ flex: 1, accentColor: 'var(--accent)' }} aria-label="Canvas font size" onChange={(e) => Settings.set('canvasFontSize', Number(e.target.value))} />
        <input type="number" className="field" min="8" max="64" value={fs} style={{ width: 60, textAlign: 'center', height: 28, padding: '0 4px', fontVariantNumeric: 'tabular-nums' }} aria-label="Canvas font size in pixels" onChange={(e) => Settings.set('canvasFontSize', Math.max(8, Math.min(64, parseInt(e.target.value, 10) || 13)))} />
        <span className="help">px</span>
      </div>
      <div className="typo-presets" style={{ margin: '6px 0 0' }}>{[[11, '11px Compact'], [13, '13px Default'], [16, '16px Medium'], [20, '20px Large'], [26, '26px Huge']].map(([v, l]) => <button key={v} type="button" className={`fs-preset${fs === v ? ' on' : ''}`} onClick={() => Settings.set('canvasFontSize', v)}>{l}</button>)}</div>
    </div>
    <div style={{ marginTop: 10 }}><label className="lbl">Text Justification in Boxes</label><Seg options={[['auto', 'Auto'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['justify', 'Justify']]} value={Settings.get('canvasFontAlign') || 'auto'} onPick={(v) => Settings.set('canvasFontAlign', v)} /></div>
    <div style={{ marginTop: 10 }}><label className="lbl">Box Width &amp; Padding (Auto-Fit)</label><Seg options={[['compact', 'Compact'], ['normal', 'Normal'], ['spacious', 'Spacious']]} value={Settings.get('canvasBoxFit') || 'normal'} onPick={(v) => Settings.set('canvasBoxFit', v)} /></div>
    <div style={{ marginTop: 10 }}><label className="lbl">Arrow Style</label><Seg options={[['curved', 'Curved'], ['straight', 'Adaptive straight']]} value={Settings.get('arrowStyle') || 'curved'} onPick={(v) => ui.setArrowStyle(v)} /></div>
    <div style={{ marginTop: 10 }}>
      <label className="lbl">Magnetic Repulsion &amp; Physics</label>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
        <label className="check" style={{ margin: 0 }}><input type="checkbox" checked={Settings.get('magneticRepulsion') !== false} onChange={(e) => ui.toggleMagnetic(e.target.checked)} /><span>Enable Real-time Magnetic Repulsion<br /><span className="help">Smoothly pushes neighboring blocks away during drag to prevent overlap</span></span></label>
        <button type="button" className="btn" style={{ marginLeft: 12 }} onClick={() => ui.stage().declutter()}><Icon name="magnet" className="sm" />Declutter Now</button>
      </div>
    </div>
    <div style={sep}>
      <label className="lbl">Custom Styling</label>
      <p className="help" style={{ margin: '2px 0 8px' }}>Clears every custom block, connection and group color for this project. Semantic status colors are unaffected.</p>
      <button className="btn" type="button" onClick={() => { actions.edit('Reset all styling', (d) => { for (const n of d.nodes) delete n.fillColor; for (const e of d.edges) delete e.colorOverride; for (const gr of d.groups) { delete gr.color; delete gr.shadow; } if (d.metadata) delete d.metadata.layerColors; }); ui.toast('All custom styling reset.', 'ok'); }}>Reset all styling</button>
    </div>
    <div style={sep}>
      <label className="lbl">AI Chat &amp; Cross-Chat Memory</label>
      <p className="help" style={{ margin: '2px 0 8px' }}>Memories persist across chats and sessions so AI understands your preferences. AI runs through FlowBlocks’ managed service — there is no personal API key to manage.</p>
      <ul className="mem-list" style={{ maxHeight: 140, overflowY: 'auto', border: '0.5px solid var(--sep)', borderRadius: 'var(--r-md)', padding: '2px 0', marginBottom: 8 }}>
        {!facts.length ? <li className="mem-item" style={{ color: 'var(--label-3)', padding: '8px 10px', justifyContent: 'center' }}>No memories saved yet.</li> : facts.map((f) => (
          <li key={f.id} className="mem-item"><span className="mem-text">{f.text}</span><span className="mem-scope">{projIds.has(f.id) ? 'project' : 'global'}</span><span className="mem-scope" style={{ marginLeft: 4 }}>{f.source === 'auto' ? 'auto' : 'pinned'}</span>
            <button className="mem-del" aria-label="Remove memory" onClick={() => { MemoryStore.removeFact(f.id, pid); ui.toast('Memory removed.'); }}><Icon name="x" className="sm" /></button></li>
        ))}
      </ul>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 10 }}>
        <input className="field" placeholder='Add a new memory (e.g. "Prefer microservices")' style={{ flex: 1, height: 28 }} value={mem} onChange={(e) => setMem(e.target.value)} />
        <select className="field" style={{ width: 85, height: 28, padding: '0 6px' }} value={scope} onChange={(e) => setScope(e.target.value)}><option value="global">Global</option><option value="project">Project</option></select>
        <button className="btn" type="button" style={{ height: 28 }} onClick={() => { if (!mem.trim()) return; MemoryStore.addFact(mem.trim(), scope, pid); setMem(''); ui.toast('Memory saved.', 'ok'); }}>Add</button>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn plain" type="button" onClick={() => { ChatStore.clear(pid); ui.toast('Chat history cleared for this project.'); }}>Clear project chat history</button>
        <button className="btn plain" type="button" onClick={() => { MemoryStore.clearProject(pid); MemoryStore.clearGlobal(); ui.toast('All memories cleared.'); }}>Clear all memories</button>
      </div>
    </div>
    <div style={sep}>
      <label className="lbl">Complete Workspace Backup &amp; Restore</label>
      <p className="help" style={{ margin: '2px 0 8px' }}>Export or import a full JSON backup including this project, its versions, chat memory and settings.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        <button className="btn" type="button" onClick={() => ui.exportCompleteJSON()}><Icon name="share" className="sm" />Export Complete Backup (JSON)</button>
        <button className="btn" type="button" onClick={() => { onClose(); ui.restoreCompleteBackup(); }}><Icon name="upload" className="sm" />Restore Backup (JSON)…</button>
      </div>
    </div>
    <div className="help" style={test?.color ? { color: test.color } : undefined}>{test?.text || ''}</div>
  </Box>;
}

/* ============================ Canvas typography popover ============================ */
export function TypographyPopover({ anchor, onClose }) {
  useSettings();
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: -9999, top: -9999 });
  const fs = Number(Settings.get('canvasFontSize')) || 13;
  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const r = anchor.getBoundingClientRect(); const pw = ref.current.offsetWidth || 290, ph = ref.current.offsetHeight || 190;
    setPos({ left: Math.max(10, Math.min(r.left, innerWidth - pw - 10)), top: Math.max(10, r.top - ph - 8) });
  }, [anchor]);
  useEffect(() => {
    if (!anchor) return undefined;
    const dismiss = (e) => { if (ref.current && !ref.current.contains(e.target) && !anchor.contains(e.target)) onClose(); };
    const t = setTimeout(() => document.addEventListener('pointerdown', dismiss), 0);
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', dismiss); };
  }, [anchor, onClose]);
  if (!anchor) return null;
  const set = (v) => Settings.set('canvasFontSize', Math.max(8, Math.min(64, parseInt(v, 10) || 13)));
  return (
    <div className="typo-pop" role="dialog" aria-label="Canvas typography settings" ref={ref} style={pos}>
      <div className="pop-head"><span>Canvas Typography</span><button className="icon-btn sm" style={{ width: 20, height: 20 }} aria-label="Close" onClick={onClose}><Icon name="x" className="sm" /></button></div>
      <div className="pop-row"><span className="pop-lbl">Size</span><input type="range" min="9" max="48" step="1" value={fs} aria-label="Font size" onChange={(e) => set(e.target.value)} /><input type="number" className="num-in" min="8" max="64" value={fs} aria-label="Font size in px" onChange={(e) => set(e.target.value)} /></div>
      <div className="typo-presets">{[11, 13, 16, 20, 26].map((v) => <button key={v} className={`fs-preset${fs === v ? ' on' : ''}`} onClick={() => set(v)}>{v}px</button>)}</div>
      <div className="pop-row"><span className="pop-lbl">Align</span><Seg options={[['auto', 'Auto'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['justify', 'Justify']]} value={Settings.get('canvasFontAlign') || 'auto'} onPick={(v) => Settings.set('canvasFontAlign', v)} /></div>
      <div className="pop-row"><span className="pop-lbl">Box fit</span><Seg options={[['compact', 'Compact'], ['normal', 'Normal'], ['spacious', 'Spacious']]} value={Settings.get('canvasBoxFit') || 'normal'} onPick={(v) => Settings.set('canvasBoxFit', v)} /></div>
    </div>
  );
}

export { generateStress };

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContext, MOD } from './EditorContext.js';
import { useEditorStore } from './state/useEditorStore.js';
import { Settings, useSettings, typographyVars, applyTheme } from './settings.js';
import { generateStress, modulePath } from '../../core/graph/index.js';
import { migrateProjectRecord } from '../../core/project/migrate.js';
import Stage from './canvas/Stage.jsx';
import Sidebar from './sidebar/Sidebar.jsx';
import Inspector from './inspector/Inspector.jsx';
import AIDock from './ai/AIDock.jsx';
import Menu from './Menu.jsx';
import { Palette, SheetHost, TypographyPopover } from './dialogs.jsx';
import { buildSVG, completeBackupJSON, download, fileBase, graphJSON, mermaidText, svgToPng } from './io.js';
import { ChatStore, MemoryStore } from './ai/stores.js';
import { buildModuleBundle, importModuleBundle } from './memory/moduleBundle.js';
import { createView3D } from './view3d/index.js';
import { Memory } from './memory/memory.js';
import { useView3D } from './view3d/View3DLayer.jsx';
import FeatureBoundary from './FeatureBoundary.jsx';
import Icon from './Icon.jsx';
import { toast as showToast } from '../../components/ui/Toast.jsx';

/** A labelled toolbar button (legacy .icon-btn.tb-btn). Module-level so re-renders never remount it —
 * menus anchor to these elements. */
const TbBtn = ({ id, icon, label, title, on, onClick, disabled, ...rest }) => (
  <button className={`icon-btn tb-btn${on ? ' on' : ''}`} id={id} title={title} disabled={disabled} onClick={onClick} {...rest}><Icon name={icon} /><span className="lbl">{label}</span></button>
);
const isTyping = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
const TYPE_OPTIONS = ['Service', 'Database', 'Queue', 'UI', 'Actor', 'External API', 'Job', 'Decision'];

/**
 * The native editor — the legacy #editor-shell, same layout and chrome: toolbar, sidebar
 * (Structure / Mermaid / Modules / Versions / Memory / Chat), stage with the floating AI dock,
 * inspector, command palette, sheets, menus. Owns the UI controller (panels, dialogs, modes that
 * aren't GraphIR) and the one keyboard map (legacy onKey). GraphIR changes go through `actions`.
 */
const COMPACT_QUERY = '(max-width: 900px)';
/** Save states that need no attention; narrow toolbars hide them to make room (fb-editor-fixes.css). */
const ROUTINE_SAVE_STATES = new Set(['Saved', 'Saving…', 'Editing…']);

function useMediaQuery(query) {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return matches;
}

export default function EditorShell({ store, actions, sizerBox, entitlements, aiUsage, saveStatus, onHome, onUpgradePrompt, track }) {
  useSettings();
  const S = useEditorStore(store, useCallback((s) => ({ graph: s.graph, canUndo: s.canUndo, canRedo: s.canRedo, undoLabel: s.undoLabel, mode: s.editorMode, selection: s.selection, ctx: s.context.activeModuleId }), []));
  const stageRef = useRef(null), aiRef = useRef(null);
  const [editMode, setEditMode] = useState(false);
  const [annForm, setAnnForm] = useState(null);
  const [menu, setMenu] = useState(null);
  const [palette, setPalette] = useState(null);   // null | { searchOnly }
  const [sheet, setSheet] = useState(null);       // null | { kind, ... }
  const [typo, setTypo] = useState(null);         // anchor element
  const [nameDraft, setNameDraft] = useState(null);
  // Below 900px the navigator and inspector are overlays (legacy CSS) that would cover the whole
  // canvas if both stayed open. There they become drawers: closed on load, one at a time, dismissed
  // by tapping the canvas. Desktop keeps the persisted per-panel settings.
  const compact = useMediaQuery(COMPACT_QUERY);
  const compactRef = useRef(compact); compactRef.current = compact;
  const [drawer, setDrawer] = useState(null); // compact only: null | 'sidebar' | 'inspector'
  useEffect(() => { if (!compact) setDrawer(null); }, [compact]);
  const setPanel = useCallback((panel, open) => {
    if (compactRef.current) setDrawer((d) => (open ? panel : d === panel ? null : d));
    else Settings.set(`${panel}Open`, open);
  }, []);
  const sidebarOpen = compact ? drawer === 'sidebar' : Settings.get('sidebarOpen') !== false;
  const inspectorOpen = compact ? drawer === 'inspector' : Settings.get('inspectorOpen') !== false;

  useEffect(() => { applyTheme(); }, []);
  useEffect(() => { if (S.graph) document.title = `${S.graph.project.name} — FlowBlocks`; }, [S.graph?.project?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  const toast = useCallback((msg, kind, action) => showToast(msg, kind || 'info', action ? { action } : undefined), []);
  const latest = useRef({}); latest.current = { entitlements, onUpgradePrompt };

  /* The 3D view: created once per editor (no three.js until first entry), disposed with the editor. */
  const [v3d] = useState(() => createView3D({
    graph: () => store.getState().graph,
    viewState: () => store.getState().viewports.__view3d,
    saveViewState: (v) => store.saveViewState('__view3d', v),
    patchMetadata: (fn) => store.patchMetadata(fn),
    select: (ids, additive) => store.select(ids, [], additive ? 'toggle' : 'replace'),
    clearSel: () => store.clearSelection(),
    setSelection: (nodes, edges) => store.select(nodes, edges),
    enterModule: (nodeId) => { const m = store.getState().graph.modules.find((x) => x.nodeId === nodeId); if (m) stageRef.current?.goTo(m.id); },
    centerOn: (id) => stageRef.current?.centerOn(id, true),
    focusStage: () => stageRef.current?.focus(),
    toast: (msg, kind) => showToast(msg, kind || 'info'),
    upgrade: (action, benefit) => latest.current.onUpgradePrompt?.(action, benefit),
    entitlements: () => latest.current.entitlements,
    download,
    fileBase: () => fileBase(store.getState().graph)
  }));
  useEffect(() => () => v3d.dispose(), [v3d]);
  useView3D(v3d);

  const ui = useMemo(() => {
    const stage = () => stageRef.current;
    const api = {
      editMode, annForm, entitlements, aiUsage, v3d,
      stage, ai: () => aiRef.current,
      ctx: () => store.getState().context.activeModuleId,
      projectId: () => store.getState().graph?.project?.id || 'default',
      registerSizer: (fn) => { if (sizerBox) sizerBox.get = fn; },
      getSizer: () => (sizerBox && sizerBox.get ? sizerBox.get() : null),
      toast,
      track: (e, params) => track?.(e, params),
      upgrade: (action, benefit) => onUpgradePrompt?.(action, benefit),
      home: () => onHome?.(),
      toggleEditMode: (force) => {
        const next = force !== undefined ? !!force : !editMode;
        setEditMode(next);
        if (next) toast('Edit Mode enabled: Drag any corner or side handle to resize');
      },
      setAnnForm,
      startAnnotation: (kind) => {
        const sel = store.getState().selection;
        if (sel.nodes.size === 1) setAnnForm({ kind, target: [...sel.nodes][0] });
        else { store.clearSelection(); setAnnForm({ kind, target: null }); }
        setPanel('inspector', true);
        requestAnimationFrame(() => { const el = document.getElementById('inspector'); if (el) el.scrollTop = 0; });
      },
      openMenu: (anchor, items) => setMenu({ anchor, items }),
      scaleMenuItems: () => [
        ...[['50% (Tiny)', 0.5], ['75% (Small)', 0.75], ['100% (Normal)', 1], ['125% (Medium)', 1.25], ['150% (Large)', 1.5], ['200% (Huge)', 2]].map(([label, v]) => ({ label, fn: () => actions.scaleSelection(v, true) })),
        { sep: true },
        { label: 'Scale Up (+15%)', kbd: ']', fn: () => actions.scaleSelection(1.15) },
        { label: 'Scale Down (-15%)', kbd: '[', fn: () => actions.scaleSelection(0.85) },
        { label: 'Reset Scale (100%)', kbd: '0', fn: () => actions.scaleSelection(1, true) }
      ],
      alignMenuItems: (ids) => {
        const set = (v) => { actions.editNodes('Align text', ids, (x) => { if (v === 'auto') delete x.align; else x.align = v; }); toast(`Text alignment: ${v[0].toUpperCase() + v.slice(1)}`); };
        return [['Auto (smart adaptive)', 'auto'], ['Left align', 'left'], ['Center align', 'center'], ['Right align', 'right'], ['Justify text', 'justify']].map(([label, v]) => ({ label, fn: () => set(v) }));
      },
      moreMenuItems: (id, { quickAdd, declutter, startRename }) => {
        const n = store.getState().graph.nodes.find((k) => k.id === id);
        const cur = n ? n.align || 'auto' : 'auto';
        const set = (v) => { actions.editNodes('Change text alignment', [id], (x) => { if (v === 'auto') delete x.align; else x.align = v; }); toast(`Text alignment: ${v[0].toUpperCase() + v.slice(1)}`); };
        return [
          { label: 'Rename', kbd: '↩', fn: () => startRename(id) },
          { label: 'Add connected block', kbd: 'Tab', fn: () => quickAdd(id) },
          { label: 'Edit size / resize', kbd: 'E', fn: () => api.toggleEditMode(true) },
          { label: 'Scale block', fn: () => setMenu({ anchor: document.getElementById('ctxbar') || document.body, items: api.scaleMenuItems() }) },
          { label: 'Repel / Declutter', kbd: '⇧M', fn: () => declutter([id]) },
          { sep: true },
          ...['auto', 'left', 'center', 'right', 'justify'].map((v) => ({ label: `Align: ${v[0].toUpperCase() + v.slice(1)} ${cur === v ? '✓' : ''}`, fn: () => set(v) })),
          { sep: true },
          { label: 'Group', kbd: `${MOD}G`, fn: () => api.createGroup() },
          { label: 'Explain with AI', fn: () => api.aiQuick('explain') },
          { sep: true },
          { label: 'Delete', kbd: '⌫', fn: () => actions.deleteSelection() }
        ];
      },
      focusAI: () => aiRef.current?.focus(),
      aiQuick: (kind) => aiRef.current?.quick(kind),
      aiRun: (mode, prompt) => aiRef.current?.run(mode, prompt),
      createGroup: () => { const gr = actions.createGroup(); if (gr) api.renameGroup(gr.id); },
      renameGroup: (id) => {
        const gr = store.getState().graph.groups.find((x) => x.id === id); if (!gr) return;
        api.prompt('Rename group', gr.name, 'Group name').then((v) => { if (v) actions.edit('Rename group', (g) => { const x = g.groups.find((k) => k.id === id); if (x) x.name = v; }); });
      },
      selectGroup: (id) => store.selectGroup(id),
      /** Jump to and select a memory item's target (legacy App.revealMemoryTarget). */
      revealMemoryTarget: (it) => {
        const g = store.getState().graph;
        if (it.targetType === 'node' || it.targetType === 'module') { if (g.nodes.some((n) => n.id === it.targetId)) stage()?.reveal(it.targetId); }
        else if (it.targetType === 'group') { if (g.groups.some((x) => x.id === it.targetId)) store.selectGroup(it.targetId); }
      },
      select: (ids) => store.select(ids),
      setSideTab: (tab) => { Settings.set('sidebarTab', tab); setPanel('sidebar', true); },
      showSidebar: (v) => setPanel('sidebar', v),
      openSheet: (kind, extra) => {
        if (kind === 'saveVersion' && store.getState().editorMode !== 'live') { toast('Leave the preview before saving a version.'); return; }
        if (kind === 'compare' && !store.getState().versions.length) { toast('Save a version first, then compare.'); return; }
        setSheet({ kind, ...(extra || {}) });
      },
      prompt: (title, value, placeholder) => new Promise((resolve) => setSheet({ kind: 'prompt', title, value, placeholder, resolve })),
      openTypography: (anchor) => setTypo((cur) => (cur ? null : anchor)),
      stepFontSize: (d) => { const next = Math.max(8, Math.min(64, (Number(Settings.get('canvasFontSize')) || 13) + d)); Settings.set('canvasFontSize', next); toast(`Canvas font: ${next}px`); },
      setArrowStyle: (style) => { Settings.set('arrowStyle', style); actions.setArrowStyle(style); toast(`Arrow style: ${style === 'straight' ? 'Adaptive straight' : 'Curved'}`); },
      toggleMagnetic: (force) => { const next = force !== undefined ? !!force : Settings.get('magneticRepulsion') === false; Settings.set('magneticRepulsion', next); toast(`Magnetic Repulsion: ${next ? 'On' : 'Off'}`); },
      markDraw: (id) => stage()?.markDraw(id),
      focusInspectorField: (name) => { setPanel('inspector', true); requestAnimationFrame(() => { const f = document.querySelector(`[data-field="${name}"]`); if (f) { f.focus(); f.select?.(); } }); },
      focusModule: (moduleId) => {
        const st = store.getState();
        const id = moduleId || st.context.activeModuleId || (st.graph.modules.find((m) => st.selection.nodes.has(m.nodeId)) || {}).id;
        if (!id) { toast('Select a module to focus.'); return; }
        stage()?.goTo(id, { fit: true });
      },
      afterImport: () => requestAnimationFrame(() => requestAnimationFrame(() => stage()?.fit(true))),
      copyMermaid: async () => { try { await navigator.clipboard.writeText(mermaidText(displayGraph())); toast('Mermaid copied', 'ok'); } catch { toast('Clipboard is blocked here. Use Download .mmd instead.', 'warn'); } },
      downloadMermaid: () => { download(`${fileBase(store.getState().graph)}.mmd`, new Blob([mermaidText(displayGraph()) + '\n'], { type: 'text/plain' })); toast('Downloaded .mmd', 'ok'); },
      exportJSON: () => { download(`${fileBase(store.getState().graph)}.flowblocks.json`, new Blob([graphJSON(store.getState())], { type: 'application/json' })); toast('Exported GraphIR JSON', 'ok'); },
      exportCompleteJSON: () => {
        try {
          const st = store.getState(); const pid = api.projectId(); const record = store.record();
          const chats = {}; for (const id of [pid, 'default']) { const m = ChatStore.messages(id); if (m.length) chats[id] = m; }
          const memories = { global: MemoryStore.globalFacts(), projects: {} }; const pf = MemoryStore.projectFacts(pid); if (pf.length) memories.projects[pid] = pf;
          let settings = {}; try { settings = JSON.parse(localStorage.getItem('fb.settings') || '{}'); } catch { /* defaults */ }
          download(`${fileBase(st.graph)}-complete-backup-${new Date().toISOString().slice(0, 10)}.json`, new Blob([completeBackupJSON(record, { settings, chats, memories })], { type: 'application/json' }));
          toast('Exported complete backup', 'ok');
        } catch { toast('Failed to export complete backup.', 'error'); }
      },
      /** Legacy IO.importCompleteJSON, hosted-mode equivalent: the backup's settings, AI chat and
       * remembered facts are restored, and its current project's graph replaces this project's
       * (after an automatic "Before restore" snapshot) — the cloud project stays the one that's open. */
      restoreCompleteBackup: () => {
        const f = document.createElement('input'); f.type = 'file'; f.accept = '.json';
        f.onchange = async () => {
          const file = f.files[0]; if (!file) return;
          const text = await file.text();
          try {
            const data = JSON.parse(text);
            if (data.format !== 'flowblocks.complete_backup' && !data.projects && !data.settings) { api.importJSON(text); return; }
            if (store.getState().editorMode !== 'live') { toast('Leave the preview to restore a backup.'); return; }
            const pid = api.projectId();
            const projects = Array.isArray(data.projects) ? data.projects.filter((p) => p && p.graph) : [];
            const source = projects.find((p) => p.id === data.currentProjectId) || projects[0] || null;
            if (data.settings && typeof data.settings === 'object') for (const [k, v] of Object.entries(data.settings)) Settings.set(k, v);
            if (data.chats && typeof data.chats === 'object') for (const [id, msgs] of Object.entries(data.chats)) if (Array.isArray(msgs)) ChatStore._write(source && id === source.id ? pid : id, { messages: msgs });
            if (data.memories && typeof data.memories === 'object') {
              if (Array.isArray(data.memories.global)) MemoryStore._writeGlobal({ facts: data.memories.global });
              for (const [id, facts] of Object.entries(data.memories.projects || {})) if (Array.isArray(facts)) MemoryStore._writeProject(source && id === source.id ? pid : id, { facts });
            }
            if (source) {
              const { record } = migrateProjectRecord({ graph: source.graph });
              if (store.getState().graph.nodes.length) store.saveVersion('Before restore', '', true);
              store.setContext(null);
              actions.replaceGraph('Restore backup', record.graph);
              api.afterImport();
            }
            toast(`Restored complete backup (${source ? 'project, ' : ''}chat, memory & settings)`, 'ok');
          } catch (err) { toast(err.message || 'Could not restore complete backup JSON.', 'error'); }
        };
        f.click();
      },
      exportModuleBundle: async (moduleId) => {
        if (entitlements && entitlements.moduleExport === false) { api.upgrade('Share the full picture of your work', 'Portable module export is a Pro feature. Upgrade to Pro to export one.'); return; }
        try {
          const b = await buildModuleBundle(store.getState().graph, moduleId); if (!b) return;
          download(b.name, new Blob([b.json], { type: 'application/json' }));
          toast(`Exported "${b.moduleName}" as a portable module.`, 'ok');
        } catch { toast('Failed to export this module.', 'error'); }
      },
      importModuleBundle: () => {
        const f = document.createElement('input'); f.type = 'file'; f.accept = '.json';
        f.onchange = async () => {
          const file = f.files[0]; if (!file) return;
          try {
            const r = await importModuleBundle(await file.text(), actions.edit);
            if (r.ok) toast(`Imported module "${r.name}" (${r.blocks} blocks, ${r.memCount} memory item${r.memCount === 1 ? '' : 's'}).`, 'ok');
            else if (r.error) toast(r.error, 'error');
          } catch { toast('Could not import that module bundle.', 'error'); }
        };
        f.click();
      },
      exportSVG: () => { const m = stage()?.model(); const r = m && buildSVG(m, stage().fontFamily()); if (!r) { toast('Nothing to export yet.'); return; } download(`${fileBase(store.getState().graph)}.svg`, new Blob([r.svg], { type: 'image/svg+xml' })); toast('Exported SVG', 'ok'); },
      exportPNG: () => { const m = stage()?.model(); const r = m && buildSVG(m, stage().fontFamily()); if (!r) { toast('Nothing to export yet.'); return; } svgToPng(r, (b) => { if (b) { download(`${fileBase(store.getState().graph)}.png`, b); toast('Exported PNG', 'ok'); } else toast('PNG export failed. Try SVG.', 'error'); }); },
      importJSON: (text) => {
        try {
          const data = JSON.parse(text);
          const graph = data.graph || data;
          if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) throw new Error('This file is not a FlowBlocks GraphIR export.');
          const { record } = migrateProjectRecord({ graph });
          if (store.getState().graph.nodes.length) store.saveVersion('Before import', '', true);
          actions.replaceGraph('Import JSON', record.graph);
          api.afterImport();
          toast('Imported GraphIR into this project', 'ok');
        } catch (err) { toast(err.message || 'Could not read that JSON file.', 'error'); }
      },
      generateStress: (kind, count) => {
        if (count >= 2000 && !window.confirm(`Generate ${count} blocks (${kind})? This replaces the current system.`)) return;
        const g = generateStress(kind, count, { longLabels: count >= 2000, varied: true });
        store.setContext(null);
        actions.replaceGraph(`Generate ${kind} ${count}`, g);
        api.afterImport();
        toast(`Generated ${g.nodes.length} blocks / ${g.edges.length} connections`, 'ok');
      }
    };
    const displayGraph = () => { const st = store.getState(); return st.editorMode === 'preview' && st.preview ? st.preview.graph : st.graph; };
    return api;
  }, [editMode, annForm, entitlements, aiUsage, v3d, store, actions, sizerBox, toast, onUpgradePrompt, onHome, track]);

  // Selection changes close an open annotation form for a different target (legacy re-render).
  useEffect(() => { if (annForm && annForm.target && !S.selection.nodes.has(annForm.target)) setAnnForm(null); }, [S.selection]); // eslint-disable-line react-hooks/exhaustive-deps

  // [[memoryId]] citation chips in AI answers open their source item (legacy AI.revealCitation).
  useEffect(() => {
    const onClick = async (e) => {
      const chip = e.target.closest && e.target.closest('.fb-editor .cite-chip'); if (!chip) return;
      const item = await Memory.get(chip.dataset.mem);
      if (!item) { toast('That memory item is no longer available.'); return; }
      ui.revealMemoryTarget(item);
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [ui, toast]);

  /* ---------- keyboard (legacy onKey) ---------- */
  useEffect(() => {
    const onKey = (e) => {
      // Any open modal owns the keyboard — the editor's own <dialog> sheets and page-level ones
      // (conflict, upgrade…). Otherwise Tab/N/Backspace would edit the graph behind a modal.
      if (document.querySelector('.fb-editor dialog[open], [aria-modal="true"]')) return;
      const mod = e.metaKey || e.ctrlKey; const k = e.key.toLowerCase(); const st = store.getState(); const stage = stageRef.current; const live = st.editorMode === 'live';
      if (mod && k === 'k') { e.preventDefault(); setPalette({ searchOnly: false }); return; }
      if (mod && k === 'f') { e.preventDefault(); setPalette({ searchOnly: true }); return; }
      if (mod && k === 'j') { e.preventDefault(); ui.focusAI(); return; }
      if (mod && k === 's') { e.preventDefault(); ui.openSheet('saveVersion'); return; }
      if (isTyping(e.target)) return;
      if (v3d.on) {
        const nothingToClose = !menu && !editMode && live && !aiRef.current?.isSheetOpen() && !st.selection.nodes.size && !st.selection.edges.size && !st.selection.group && !st.context.activeModuleId;
        if (v3d.onKey(e, k, mod, { canExitOnEscape: nothingToClose })) return;
      }
      if (mod && k === 'z') { e.preventDefault(); if (!live) return; if (e.shiftKey) store.redo(); else store.undo(); return; }
      if (mod && k === 'y') { e.preventDefault(); if (live) store.redo(); return; }
      if (mod && k === 'd') { e.preventDefault(); actions.duplicateSelection(); return; }
      if (mod && k === 'a') { e.preventDefault(); stage?.selectAll(); return; }
      if (mod && k === 'g') { e.preventDefault(); if (e.altKey) actions.createModule(); else ui.createGroup(); return; }
      if (mod && (k === '=' || k === '+')) { e.preventDefault(); stage?.zoomBy(1.2); return; }
      if (mod && k === '-') { e.preventDefault(); stage?.zoomBy(1 / 1.2); return; }
      if (mod && k === '0') { e.preventDefault(); stage?.zoom100(); return; }
      if (mod) return;
      if (k === 'd' && !e.shiftKey && !e.altKey) { e.preventDefault(); v3d.toggle(); return; }
      if (e.key === '/') { e.preventDefault(); setPalette({ searchOnly: false }); return; }
      if (e.key === 'Escape') {
        if (menu) { setMenu(null); return; }
        if (typo) { setTypo(null); return; }
        if (editMode) { setEditMode(false); return; }
        if (aiRef.current?.isSheetOpen() && st.editorMode !== 'proposal') { aiRef.current.closeSheet(); return; }
        if (!live) { actions.exitMode(); return; }
        if (st.selection.nodes.size || st.selection.edges.size || st.selection.group) { store.clearSelection(); return; }
        if (st.context.activeModuleId) { const p = modulePath(st.graph, st.context.activeModuleId); stage?.goTo(p.length > 1 ? p[p.length - 2].id : null); }
        return;
      }
      if (k === 'e' && !e.shiftKey) { e.preventDefault(); ui.toggleEditMode(); return; }
      if (e.key === '!' || (e.shiftKey && e.code === 'Digit1')) { e.preventDefault(); stage?.fit(true); return; }
      if (e.shiftKey && k === 'a') { e.preventDefault(); stage?.autoLayout(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); actions.deleteSelection(); return; }
      if (k === 'n' && !e.shiftKey) { e.preventDefault(); if (live) stage?.addBlockCenter(); return; }
      if (e.key === 'Tab' && st.selection.nodes.size === 1 && live) { e.preventDefault(); stage?.quickAdd([...st.selection.nodes][0]); return; }
      if (e.key === 'Enter' && st.selection.nodes.size === 1 && e.target.id === 'stage') { e.preventDefault(); stage?.startRename([...st.selection.nodes][0]); return; }
      if (e.shiftKey && (e.key === '{' || e.key === '[')) { e.preventDefault(); ui.stepFontSize(-1); return; }
      if (e.shiftKey && (e.key === '}' || e.key === ']')) { e.preventDefault(); ui.stepFontSize(1); return; }
      if (e.shiftKey && k === 'm') { e.preventDefault(); stage?.declutter(); return; }
      if (k === 'm' && !e.shiftKey) { e.preventDefault(); ui.toggleMagnetic(); return; }
      if (e.key === '[' && !e.shiftKey && st.selection.nodes.size) { e.preventDefault(); actions.scaleSelection(0.85); return; }
      if (e.key === ']' && !e.shiftKey && st.selection.nodes.size) { e.preventDefault(); actions.scaleSelection(1.15); return; }
      if (e.key === '0' && !e.shiftKey && st.selection.nodes.size) { e.preventDefault(); actions.scaleSelection(1, true); return; }
      const step = e.shiftKey ? 40 : 8;
      const arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (arrows[e.key] && st.selection.nodes.size) { e.preventDefault(); actions.nudge(...arrows[e.key]); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [store, actions, ui, menu, typo, editMode, v3d]);

  if (!S.graph) return null;
  const groupCount = S.graph.groups.length;
  const magnetOn = Settings.get('magneticRepulsion') !== false;
  const projName = nameDraft != null ? nameDraft : S.graph.project.name;
  return (
    <EditorContext.Provider value={{ store, actions, ui }}>
      <div className="fb-editor" style={typographyVars()}>
        <div id="app">
          <div id="editor-shell" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <header className="toolbar" role="toolbar" aria-label="Project toolbar">
              <div className="tb-group">
                <button className="icon-btn" id="btn-home" title="All projects" aria-label="All projects" onClick={onHome}><Icon name="tbBack" /></button>
                <button className={`icon-btn${sidebarOpen ? ' on' : ''}`} id="btn-sidebar" title="Toggle sidebar" aria-label="Toggle sidebar" onClick={() => setPanel('sidebar', !sidebarOpen)}><Icon name="tbSidebar" /></button>
              </div>
              <div className="title-wrap">
                <input className="proj-name" id="proj-name" aria-label="Project name" spellCheck={false} value={projName} size={Math.max(8, Math.min(40, projName.length + 1))}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }}
                  onBlur={() => { const v = (nameDraft || '').trim(); if (nameDraft != null && v && v !== S.graph.project.name) actions.renameProject(v); setNameDraft(null); }} />
                <span className="save-state" id="save-state" aria-live="polite" data-tone={ROUTINE_SAVE_STATES.has(saveStatus) ? 'ok' : 'attention'}>{saveStatus}</span>
              </div>
              <div className="spacer" />
              <button className="search-pill" id="btn-search" aria-label="Search blocks" onClick={() => setPalette({ searchOnly: true })}><Icon name="search" className="sm" /><span>Search</span><span className="kbd">{MOD}F</span></button>
              <span className="tb-sep" />
              <div className="tb-group">
                <button className="icon-btn" id="btn-undo" aria-label="Undo" title={S.canUndo ? `Undo ${S.undoLabel.toLowerCase()} (${MOD}Z)` : `Undo (${MOD}Z)`} disabled={!S.canUndo || S.mode !== 'live'} onClick={() => store.undo()}><Icon name="undo" /></button>
                <button className="icon-btn" id="btn-redo" aria-label="Redo" title="Redo" disabled={!S.canRedo || S.mode !== 'live'} onClick={() => store.redo()}><Icon name="redo" /></button>
              </div>
              <span className="tb-sep" />
              <div className="tb-group">
                <TbBtn id="btn-version" icon="bookmark" label="Save version" title={`Save version (${MOD}S)`} onClick={() => ui.openSheet('saveVersion')} />
                <TbBtn id="btn-compare" icon="compare" label="Compare" title="Compare versions" onClick={() => ui.openSheet('compare')} />
                <TbBtn id="btn-layout" icon="layout" label="Layout" title="Auto layout" aria-haspopup="menu" onClick={(e) => {
                  const cur = S.graph.board.arrowStyle || Settings.get('arrowStyle') || 'curved'; const st = stageRef.current;
                  ui.openMenu(e.currentTarget, [
                    { label: 'Auto layout', kbd: '⇧A', fn: () => st.autoLayout() },
                    { label: 'Declutter / Repel overlapping blocks', kbd: '⇧M', fn: () => st.declutter() },
                    { label: 'Convert all groups to modules', fn: () => actions.convertAllGroupsToModules() },
                    { sep: true }, { section: 'Spacing & Scale' },
                    { label: 'Expand diagram spacing (1.25x)', fn: () => actions.scaleDiagram(1.25) },
                    { label: 'Compact diagram spacing (0.8x)', fn: () => actions.scaleDiagram(0.8) },
                    { sep: true }, { section: 'Direction' },
                    { label: 'Left to right', fn: () => st.autoLayout('LR') }, { label: 'Top to bottom', fn: () => st.autoLayout('TB') },
                    { label: 'Right to left', fn: () => st.autoLayout('RL') }, { label: 'Bottom to top', fn: () => st.autoLayout('BT') },
                    { sep: true }, { section: 'Arrow style' },
                    { label: `${cur === 'curved' ? '✓ ' : '   '}Curved arrows`, fn: () => ui.setArrowStyle('curved') },
                    { label: `${cur === 'straight' ? '✓ ' : '   '}Adaptive straight arrows`, fn: () => ui.setArrowStyle('straight') }
                  ]);
                }} />
                <TbBtn id="btn-magnet" icon="magnet" label="Magnet" title="Magnetic Repulsion (M)" on={magnetOn} onClick={() => ui.toggleMagnetic()} />
                <TbBtn id="btn-edit-mode" icon="tbEdit" label="Edit Size" title="Toggle Edit / Resize Mode (E)" on={editMode} onClick={() => ui.toggleEditMode()} />
                <TbBtn id="btn-groups-to-modules" icon="tbG2M" label={groupCount ? `Groups → Modules (${groupCount})` : 'Groups → Modules'} aria-label="Convert all groups to modules"
                  title={groupCount ? `Convert all ${groupCount} group${groupCount === 1 ? '' : 's'} to module${groupCount === 1 ? '' : 's'}` : 'Convert all groups to modules (no groups)'} disabled={!groupCount} onClick={() => actions.convertAllGroupsToModules()} />
                <TbBtn id="btn-3d" icon="tb3d" label="3D" title="3D view (D)" on={v3d.btn === 'on'} aria-pressed={v3d.btn === 'on' ? 'true' : 'false'} aria-busy={v3d.btn === 'loading' ? 'true' : 'false'} onClick={() => v3d.toggle()} />
                <TbBtn id="btn-export" icon="share" label="Export" title="Import and export" aria-haspopup="menu" onClick={(e) => ui.openMenu(e.currentTarget, [
                  { section: 'Export' }, { label: 'Copy Mermaid', fn: () => ui.copyMermaid() }, { label: 'Download .mmd', fn: () => ui.downloadMermaid() },
                  { label: 'SVG image', fn: () => ui.exportSVG() }, { label: 'PNG image', fn: () => ui.exportPNG() }, { label: 'GraphIR JSON', fn: () => ui.exportJSON() },
                  { label: 'Complete backup (JSON)', fn: () => ui.exportCompleteJSON() },
                  ...(v3d.on ? [{ sep: true }, { section: '3D' }, { label: '3D snapshot (PNG)', fn: () => v3d.snapshot() }, { label: '3D model (GLB)', fn: () => v3d.exportGLB() }] : []),
                  { sep: true }, { section: 'Import' }, { label: 'Paste Mermaid…', fn: () => ui.openSheet('importMermaid') },
                  { label: 'Open file…', fn: () => { const f = document.createElement('input'); f.type = 'file'; f.accept = '.mmd,.mermaid,.md,.txt,.json'; f.onchange = async () => { const file = f.files[0]; if (!file) return; const t = await file.text(); if (/\.json$/i.test(file.name)) ui.importJSON(t); else { const r = actions.importMermaid(t); if (r.ok) ui.afterImport(); else toast(r.errors?.[0]?.msg || 'Could not read that file.', 'error'); } }; f.click(); } },
                  { label: 'Restore complete backup (JSON)…', fn: () => ui.restoreCompleteBackup() },
                  { label: 'Import module bundle…', fn: () => ui.importModuleBundle() },
                  { label: 'Generate with AI…', fn: () => ui.openSheet('generate') }
                ])} />
              </div>
              <span className="tb-sep" />
              <div className="tb-group">
                <button className="icon-btn" id="btn-help" title="Keyboard shortcuts" aria-label="Keyboard shortcuts" onClick={() => ui.openSheet('shortcuts')}><Icon name="tbHelp" /></button>
                <button className="icon-btn" id="btn-settings" title="Settings" aria-label="Settings" onClick={() => ui.openSheet('settings')}><Icon name="gear" /></button>
                <button className="icon-btn" id="btn-admin-security" title="Admin & Security" aria-label="Admin & Security" onClick={() => ui.openSheet('adminSecurity')}><Icon name="lock" /></button>
                <button className={`icon-btn${inspectorOpen ? ' on' : ''}`} id="btn-inspector" title="Toggle inspector" aria-label="Toggle inspector" onClick={() => setPanel('inspector', !inspectorOpen)}><Icon name="tbInspector" /></button>
              </div>
            </header>
            <div className="workspace">
              <FeatureBoundary name="The navigator" as="aside" className={`sidebar${sidebarOpen ? '' : ' hidden'}`} id="sidebar"><Sidebar hidden={!sidebarOpen} /></FeatureBoundary>
              {compact && drawer && <div className="fb-drawer-scrim" aria-hidden="true" onPointerDown={() => setDrawer(null)} />}
              <Stage ref={stageRef}><FeatureBoundary name="The AI assistant" compact><AIDock ref={aiRef} /></FeatureBoundary></Stage>
              <aside className={`inspector${inspectorOpen ? '' : ' hidden'}`} id="inspector" aria-label="Inspector"><FeatureBoundary name="The inspector"><Inspector /></FeatureBoundary></aside>
            </div>
          </div>
        </div>
        <datalist id="type-options">{TYPE_OPTIONS.map((t) => <option key={t} value={t} />)}</datalist>
        <FeatureBoundary name="The command palette" compact resetKey={!!palette}><Palette open={!!palette} searchOnly={!!palette?.searchOnly} onClose={() => setPalette(null)} /></FeatureBoundary>
        <FeatureBoundary name="This dialog" compact resetKey={sheet?.kind || null}><SheetHost sheet={sheet} onClose={() => setSheet(null)} /></FeatureBoundary>
        <FeatureBoundary name="This menu" compact resetKey={menu}><Menu menu={menu} onClose={() => setMenu(null)} /></FeatureBoundary>
        <FeatureBoundary name="Typography" compact resetKey={typo}><TypographyPopover anchor={typo} onClose={() => setTypo(null)} /></FeatureBoundary>
      </div>
    </EditorContext.Provider>
  );
}

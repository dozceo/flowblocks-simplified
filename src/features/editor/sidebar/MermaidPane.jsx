import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useEditor } from '../EditorContext.js';
import { useEditorStore } from '../state/useEditorStore.js';
import { Settings } from '../settings.js';
import { index as gIndex, matchSubgraphEnd, parseMermaid, placeNewNodes, reconcile, serialize } from '../../../core/graph/index.js';
import Icon from '../Icon.jsx';

/** Clips one module's interior out of a full serialize() result as flat, dedented text (legacy MM.computeClip). */
function computeClip(s, moduleNode) {
  const declLine = s.lineMap.nodes[moduleNode.id];
  if (declLine === undefined) return null;
  const fullLines = s.text.split('\n');
  const endLine = matchSubgraphEnd(fullLines, declLine);
  const interior = fullLines.slice(declLine + 1, endLine);
  const indents = interior.filter((l) => l.trim()).map((l) => (l.match(/^ */) || [''])[0].length);
  const indent = indents.length ? Math.min(...indents) : 4;
  return { fullLines, declLine, endLine, indent, text: interior.map((l) => l.slice(indent)).join('\n') };
}
function scopedLineMap(full, clip) {
  const offset = clip.declLine + 1; const inRange = (l) => l >= offset && l < clip.endLine;
  const lines = {}; for (const [l, ids] of Object.entries(full.lines)) if (inRange(+l)) lines[+l - offset] = ids;
  const nodes = {}; for (const [id, l] of Object.entries(full.nodes)) if (inRange(l)) nodes[id] = l - offset;
  const edges = {}; for (const [id, l] of Object.entries(full.edges)) if (inRange(l)) edges[id] = l - offset;
  return { lines, nodes, edges };
}

/**
 * The Mermaid editor — legacy MM, in React. Debounced parse (450 ms) → reconcile (never a blind
 * replace) → one "Edit Mermaid" commit. Scope toggles between the whole project and just the
 * module open on the canvas. Moving the caret selects that line's blocks on the canvas; selecting
 * on the canvas highlights their lines here.
 */
export default function MermaidPane() {
  const { store, actions, ui } = useEditor();
  const S = useEditorStore(store, useCallback((s) => ({ graph: s.graph, mode: s.editorMode, preview: s.preview, ctx: s.context.activeModuleId, selection: s.selection, lastChange: s.lastChange }), []));
  const ta = useRef(null), gutter = useRef(null);
  const [text, setText] = useState('');
  const [scope, setScope] = useState(S.ctx ? 'module' : 'project');
  const [errors, setErrors] = useState([]);
  const [partial, setPartial] = useState([]);
  const [status, setStatus] = useState('ok');
  const [scrollTop, setScrollTop] = useState(0);
  const lastText = useRef(''); const lineMap = useRef(null); const lastCtx = useRef(S.ctx); const timer = useRef(0);

  const currentModuleNode = () => {
    const st = store.getState(); if (!st.context.activeModuleId || !st.graph) return null;
    const m = st.graph.modules.find((x) => x.id === st.context.activeModuleId);
    return m ? st.graph.nodes.find((n) => n.id === m.nodeId) || null : null;
  };

  // legacy MM.syncFromGraph
  useEffect(() => {
    if (!S.graph) return;
    let sc = scope;
    if (lastCtx.current !== S.ctx) { lastCtx.current = S.ctx; sc = S.ctx ? 'module' : 'project'; setScope(sc); lastText.current = ''; }
    if (S.lastChange?.source === 'editor' && S.mode === 'live') return; // our own edit — the caret stays where it is
    const g = S.mode === 'preview' && S.preview ? S.preview.graph : S.graph;
    const s = serialize(g);
    let target = { text: s.text, lineMap: s.lineMap };
    const node = S.mode === 'live' && sc === 'module' ? currentModuleNode() : null;
    if (node) { const clip = computeClip(s, node); if (clip) target = { text: clip.text, lineMap: scopedLineMap(s.lineMap, clip) }; else setScope('project'); }
    const el = ta.current;
    if (el && document.activeElement === el && el.value !== lastText.current && !errors.length) return;
    lineMap.current = target.lineMap;
    if (el && el.value === target.text && !errors.length) return;
    const hadErr = errors.length && el && el.value !== lastText.current;
    setText(target.text); lastText.current = target.text; setErrors([]); setPartial([]);
    setStatus(S.mode === 'preview' ? 'preview' : 'ok');
    if (hadErr) ui.toast('The Mermaid editor was refreshed from the canvas. Your unfinished edit was discarded.', 'warn');
  }, [S.graph, S.mode, S.preview, S.ctx, scope]); // eslint-disable-line react-hooks/exhaustive-deps

  const parse = (value) => {
    if (store.getState().editorMode !== 'live') { setStatus('err'); setErrors([{ line: 0, msg: 'Leave the preview to edit Mermaid.' }]); return; }
    const node = scope === 'module' ? currentModuleNode() : null;
    let fullText = value, clip = null;
    const G = store.getState().graph;
    if (node) {
      clip = computeClip(serialize(G), node);
      if (!clip) { setScope('project'); return; }
      const fl = clip.fullLines.slice();
      fl.splice(clip.declLine + 1, clip.endLine - clip.declLine - 1, ...value.split('\n').map((l) => (l ? ' '.repeat(clip.indent) + l : l)));
      fullText = fl.join('\n');
    }
    const r = parseMermaid(fullText, { defaultArrowStyle: G.board.arrowStyle || Settings.get('arrowStyle') });
    let errs = r.errors;
    if (clip) {
      const n = value.split('\n').length; const inClip = (l) => l >= clip.declLine + 1 && l < clip.declLine + 1 + n;
      const remapped = []; let outside = false;
      for (const e of r.errors) { if (inClip(e.line)) remapped.push({ ...e, line: e.line - (clip.declLine + 1) }); else outside = true; }
      errs = remapped;
      if (outside && !remapped.length) { setErrors([]); setStatus('err-outside'); return; }
    }
    setErrors(errs); setPartial(r.partial || []);
    if (!r.graph || errs.length) { setStatus('err'); return; }
    const next = placeNewNodes(reconcile(G, r.graph));
    lastText.current = value;
    actions.replaceGraph('Edit Mermaid', next, { source: 'editor' });
    const s2 = serialize(store.getState().graph);
    if (node) { const c2 = computeClip(s2, currentModuleNode() || node); lineMap.current = c2 ? scopedLineMap(s2.lineMap, c2) : null; }
    else lineMap.current = s2.lineMap;
    setStatus((r.partial || []).length ? 'partial' : 'ok');
  };
  const parseSoon = (value) => { clearTimeout(timer.current); timer.current = setTimeout(() => parse(value), 450); };
  useEffect(() => () => clearTimeout(timer.current), []);

  const selectLine = (line) => {
    if (!lineMap.current || errors.length || ta.current.value !== lastText.current) return;
    const ids = lineMap.current.lines[line] || [];
    const idx = gIndex(store.getState().graph);
    const nodes = ids.filter((id) => idx.nodes.has(id)), edges = ids.filter((id) => idx.edges.has(id));
    const st = ui.stage();
    if (nodes.length === 1 && !st.isVisible(nodes[0])) { st.reveal(nodes[0]); return; }
    store.select(nodes.filter((id) => st.isVisible(id)), edges);
  };
  const caret = () => { const el = ta.current; selectLine(el.value.slice(0, el.selectionStart).split('\n').length - 1); };
  const gotoLine = (line) => {
    const el = ta.current; const lines = el.value.split('\n'); let pos = 0; for (let i = 0; i < line; i++) pos += lines[i].length + 1;
    el.focus(); el.setSelectionRange(pos, pos + (lines[line] || '').length); el.scrollTop = Math.max(0, line * 19 - el.clientHeight / 2);
  };

  // selection → highlighted lines (legacy MM.highlightSelection), scrolling the first into view
  const hlLines = [];
  if (lineMap.current && text === lastText.current) {
    const set = new Set();
    for (const id of S.selection.nodes) if (lineMap.current.nodes[id] !== undefined) set.add(lineMap.current.nodes[id]);
    for (const id of S.selection.edges) if (lineMap.current.edges[id] !== undefined) set.add(lineMap.current.edges[id]);
    hlLines.push(...set);
  }
  useLayoutEffect(() => {
    const el = ta.current; if (!el || !hlLines.length || document.activeElement === el) return;
    const y = Math.min(...hlLines) * 19;
    if (y < el.scrollTop || y > el.scrollTop + el.clientHeight - 40) { el.scrollTop = Math.max(0, y - 60); setScrollTop(el.scrollTop); }
  }, [S.selection]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => { if (gutter.current) gutter.current.scrollTop = scrollTop; }, [scrollTop, text, errors]);
  const errLines = new Set(errors.map((e) => e.line));
  const statusText = { ok: 'In sync with the canvas', pending: 'Checking…', err: `${errors.length} problem${errors.length === 1 ? '' : 's'}. The canvas keeps the last valid version.`,
    'err-outside': 'This edit affects Mermaid outside the module (e.g. an unmatched "end"). Switch to Whole project to see it.',
    partial: `Partially supported Mermaid syntax. ${partial.length} line${partial.length > 1 ? 's' : ''} kept as comments.`, preview: 'Read-only while previewing a version' }[status];
  const hasModule = !!S.ctx;
  const lineCount = text.split('\n').length;
  return (
    <div id="mm-pane" className="mm-wrap">
      <div className="mm-bar">
        <div className={`mm-status${status.startsWith('err') ? ' err' : status === 'partial' ? ' partial' : ''}`} id="mm-status" role="status"><span className="dot" /><span>{statusText}</span></div>
        <div className="seg mm-scope" id="mm-scope" role="group" aria-label="Mermaid edit scope">
          <button type="button" aria-pressed={scope === 'module' ? 'true' : 'false'} disabled={!hasModule} onClick={() => { if (hasModule && scope !== 'module') { setScope('module'); lastText.current = ''; setErrors([]); } }}>This module</button>
          <button type="button" aria-pressed={scope === 'project' ? 'true' : 'false'} onClick={() => { if (scope !== 'project') { setScope('project'); lastText.current = ''; setErrors([]); } }}>Whole project</button>
        </div>
        <button className="icon-btn" id="mm-copy" title="Copy Mermaid" aria-label="Copy Mermaid" onClick={() => ui.copyMermaid()}><Icon name="duplicate" className="sm" /></button>
      </div>
      <div className="mm-editor">
        <div className="mm-gutter" id="mm-gutter" ref={gutter} aria-hidden="true">
          {Array.from({ length: lineCount }, (_, i) => <div key={i} className={errLines.has(i) ? 'err' : ''}>{i + 1}</div>)}
        </div>
        <div className="mm-scroll">
          <div className="mm-back" id="mm-back" aria-hidden="true">
            {errors.map((e, i) => <div key={`e${i}`} className="mm-hl err" style={{ top: 10 + e.line * 19 - scrollTop }} />)}
            {hlLines.map((l) => <div key={`s${l}`} className="mm-hl" style={{ top: 10 + l * 19 - scrollTop }} />)}
          </div>
          <textarea className="mm-text" id="mm-text" ref={ta} spellCheck={false} autoCapitalize="off" autoComplete="off" aria-label="Mermaid source"
            value={text} readOnly={S.mode !== 'live'}
            onChange={(e) => { setText(e.target.value); setStatus('pending'); parseSoon(e.target.value); }}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            onClick={caret} onKeyUp={(e) => { if (e.key.startsWith('Arrow')) caret(); }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Tab') { e.preventDefault(); const el = e.currentTarget; const s = el.selectionStart; const v = el.value.slice(0, s) + '    ' + el.value.slice(el.selectionEnd); setText(v); requestAnimationFrame(() => el.setSelectionRange(s + 4, s + 4)); setStatus('pending'); parseSoon(v); }
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); clearTimeout(timer.current); parse(e.currentTarget.value); }
            }} />
        </div>
      </div>
      <div className="mm-errors" id="mm-errors" aria-live="polite">
        {errors.slice(0, 6).map((e, i) => <div key={i} className="mm-err" role="button" tabIndex={0} onClick={() => gotoLine(e.line)}><b>Line {e.line + 1}</b><span>{e.msg}</span></div>)}
      </div>
    </div>
  );
}

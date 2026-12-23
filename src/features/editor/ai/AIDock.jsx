import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from 'react';
import { useEditor } from '../EditorContext.js';
import { useEditorStore } from '../state/useEditorStore.js';
import { describeOp } from '../../../core/graph/index.js';
import { ask, buildAIContext, extractFacts, plan } from '../../../services/aiService.js';
import { ChatStore, MemoryStore, aiVersion, classifyPlanResponse, renderMarkdown, subscribeAI } from './stores.js';
import Icon from '../Icon.jsx';
import { Memory } from '../memory/memory.js';

const PLACEHOLDER = { ask: 'Ask about this system — nothing will change', plan: 'Describe a change — you’ll review it first', build: 'Describe a change to apply' };
const QUICK = {
  explain: ['ask', 'Explain what the selected blocks do and how they relate to the rest of the system.'],
  problems: ['ask', 'Find likely problems in this part of the system: bottlenecks, single points of failure, missing failure handling, unclear responsibilities.'],
  deps: ['ask', 'List what the selected blocks depend on and what depends on them, directly and indirectly.'],
  simplify: ['plan', 'Simplify this part of the system without losing behaviour. Merge redundant blocks and remove unnecessary connections.'],
  missing: ['plan', 'Add missing steps, error paths and failure states to this part of the system.'],
  risks: ['plan', 'Identify the main risks in this part of the system and add them as addRisk annotations on the relevant blocks.'],
  document: ['plan', 'Write concise descriptions for these blocks with updateNode, and add decision or assumption annotations where the design implies them.'],
  alternative: ['plan', 'Propose an alternative design for this part of the system that improves reliability or clarity. Show it as concrete operations.']
};
let autoCounter = 0;

/**
 * The AI composer — the legacy #aidock: Ask (read-only chat), Plan (reviewable typed operations)
 * and Build (small, non-destructive changes apply directly; anything larger is previewed). Talks to
 * the managed aiGateway only (services/aiService.js). Every change goes through
 * graphActions.previewProposal → applyProposal, so a recovery snapshot is saved first.
 */
const AIDock = forwardRef(function AIDock(_, ref) {
  const { store, actions, ui } = useEditor();
  const S = useEditorStore(store, useCallback((s) => ({ graph: s.graph, selection: s.selection, ctx: s.context.activeModuleId, mode: s.editorMode, proposal: s.proposal }), []));
  useSyncExternalStore(subscribeAI, aiVersion, aiVersion);
  const [mode, setMode] = useState('ask');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState(null); // null | {kind:'chat'} | {kind:'thinking', title, text} | {kind:'error', message, retry} | {kind:'info', title, text} | {kind:'memories'}
  const [thinking, setThinking] = useState(false);
  const [offset, setOffset] = useState(null);
  const inputRef = useRef(null), threadRef = useRef(null), ctrl = useRef(null);
  const pid = ui.projectId();

  const disabled = ui.entitlements && ui.entitlements.ai === false;
  const exhausted = ui.aiUsage && ui.aiUsage.limit != null && ui.aiUsage.remaining != null && ui.aiUsage.remaining <= 0;
  const ctxInfo = S.graph ? buildAIContext(S.graph, { selectedNodeIds: [...S.selection.nodes], activeModuleId: S.ctx }) : null;
  const msgs = ChatStore.messages(pid);

  useEffect(() => { if (threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight; }, [msgs.length, thinking, sheet]);
  // Legacy grows the box only as you type; an empty box keeps its CSS height (a long placeholder doesn't grow it).
  useEffect(() => { const el = inputRef.current; if (!el) return; if (!input) { el.style.height = ''; return; } el.style.height = 'auto'; el.style.height = Math.min(120, el.scrollHeight) + 'px'; }, [input]);
  // Leaving proposal mode from elsewhere (Escape, Reject in the banner) closes the review sheet.
  useEffect(() => { if (S.mode !== 'proposal' && sheet?.kind === 'proposal') setSheet(null); }, [S.mode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (S.mode === 'proposal') setSheet({ kind: 'proposal' }); }, [S.mode]);

  const run = useCallback(async (m, prompt) => {
    if (disabled) { ui.upgrade('Use AI Ask, Plan and Build', 'Get AI assistance for understanding and evolving your system.'); return; }
    const st = store.getState();
    if (st.editorMode !== 'live' && st.editorMode !== 'proposal') actions.exitMode();
    if (store.getState().editorMode === 'proposal') actions.rejectProposal(true);
    const graph = store.getState().graph;
    const args = { graph, prompt, selectedNodeIds: [...store.getState().selection.nodes], activeModuleId: store.getState().context.activeModuleId, history: ChatStore.recentTurns(pid, 6), memory: MemoryStore.contextString(pid) };
    // Rich Memory, scoped like the context itself: CAG scope summary + RAG hits (legacy AI.run order)
    const scope = buildAIContext(graph, { selectedNodeIds: args.selectedNodeIds, activeModuleId: args.activeModuleId });
    const withMemory = async () => ({ ...args, augment: (await Memory.cagBlock(graph, scope.scopeKey)) + (await Memory.ragBlock(prompt, scope.nodeIds)) });
    ChatStore.add(pid, { role: 'user', text: prompt, mode: m });
    const c = new AbortController(); ctrl.current = c; setBusy(true);
    ui.track(m === 'ask' ? 'ai_ask' : 'ai_plan');
    try {
      if (m === 'ask') {
        setSheet({ kind: 'chat' }); setThinking(true);
        const r = await ask({ ...(await withMemory()), signal: c.signal });
        if (c.signal.aborted) return;
        ChatStore.add(pid, { role: 'model', text: r.text, mode: m });
      } else {
        setSheet({ kind: 'thinking', title: m === 'plan' ? 'Planning changes' : 'Building', text: 'Designing operations' });
        const r = await plan({ ...(await withMemory()), signal: c.signal });
        if (c.signal.aborted) { setSheet(null); return; }
        const ops = Array.isArray(r.response?.operations) ? r.response.operations : null;
        if (ops && !ops.length) {
          ChatStore.add(pid, { role: 'model', text: r.response.summary || 'No changes needed for this request.', mode: m });
          setSheet({ kind: 'info', title: 'No changes proposed', text: r.response.summary || 'The AI did not propose any changes for this request.' });
          return;
        }
        const prop = actions.previewProposal(r.response, prompt);
        if (!prop) { setSheet({ kind: 'error', message: 'The AI response could not be used. Nothing was changed.', retry: () => run(m, prompt) }); return; }
        const destructive = prop.operations.some((o) => /^delete|createModule|moveNodeToModule/.test(o.op));
        if (m === 'build' && prop.operations.length <= 3 && !destructive) {
          const ok = prop.results.filter((x) => x.ok).length;
          if (!ok) { actions.rejectProposal(true); throw new Error(prop.results.map((x) => x.error).filter(Boolean)[0] || 'None of the operations were valid.'); }
          actions.applyProposal();
          ChatStore.add(pid, { role: 'model', text: `Applied ${ok} change${ok > 1 ? 's' : ''}: ${prop.summary || prompt}`, mode: m });
          setSheet(null);
        } else {
          ChatStore.add(pid, { role: 'model', text: `Proposed ${prop.operations.length} changes: ${prop.summary || ''}`.trim(), mode: m, proposal: true });
          setSheet({ kind: 'proposal', note: m === 'build' ? 'This change is large or removes things, so it needs your review.' : '' });
        }
      }
      if (++autoCounter % 5 === 0) {
        const recent = ChatStore.messages(pid).slice(-10);
        if (recent.length >= 4) extractFacts(recent.map((x) => `${x.role}: ${x.text.slice(0, 200)}`).join('\n')).then((facts) => { for (const f of facts.slice(0, 2)) if (typeof f === 'string' && f.trim().length > 5) MemoryStore.addFact(f.trim(), 'project', pid, 'auto'); }).catch(() => {});
      }
    } catch (err) {
      if (err.code === 'ABORT' || c.signal.aborted) { setSheet(null); return; }
      ui.track('ai_error', { code: String(err.code || 'unknown').toLowerCase(), mode: m });
      if (err.code === 'LIMIT') ui.upgrade('Keep using AI this period', err.message);
      ChatStore.add(pid, { role: 'model', text: `Error: ${err.message}`, mode: m });
      setSheet({ kind: 'error', message: err.message, retry: () => run(m, prompt) });
    } finally { setBusy(false); setThinking(false); ctrl.current = null; }
  }, [store, actions, ui, pid, disabled]);

  const slash = (text) => {
    if (/^\/remember\s+/i.test(text)) { const f = text.replace(/^\/remember\s+/i, '').trim(); if (!f) { ui.toast('Usage: /remember <fact to save>'); return true; } MemoryStore.addFact(f, 'global', pid); ui.toast(`Remembered: "${f.slice(0, 60)}"`, 'ok'); ChatStore.add(pid, { role: 'user', text }); ChatStore.add(pid, { role: 'model', text: 'Got it — I’ll remember that across all your projects.' }); setSheet({ kind: 'chat' }); return true; }
    if (/^\/remember-project\s+/i.test(text)) { const f = text.replace(/^\/remember-project\s+/i, '').trim(); if (!f) { ui.toast('Usage: /remember-project <fact to save>'); return true; } MemoryStore.addFact(f, 'project', pid); ui.toast(`Remembered for this project: "${f.slice(0, 60)}"`, 'ok'); ChatStore.add(pid, { role: 'user', text }); ChatStore.add(pid, { role: 'model', text: 'Got it — I’ll remember that for this project.' }); setSheet({ kind: 'chat' }); return true; }
    if (/^\/forget$/i.test(text)) { if (!MemoryStore.allFacts(pid).length) { ui.toast('No memories stored.'); return true; } setSheet({ kind: 'memories' }); return true; }
    if (/^\/clear$/i.test(text)) { ChatStore.clear(pid); ui.toast('Chat history cleared for this project.'); return true; }
    return false;
  };
  const submit = () => { const t = input.trim(); if (!t || busy) return; setInput(''); if (slash(t)) return; run(mode, t); };
  const stop = () => { if (ctrl.current) ctrl.current.abort(); };
  const closeSheet = () => { if (store.getState().editorMode === 'proposal') { actions.rejectProposal(); return; } stop(); setSheet(null); };

  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus(),
    setMode: (m) => setMode(m),
    run: (m, p) => { setMode(m); run(m, p); },
    quick: (kind) => { if (kind === 'module') { actions.createModule(); return; } const q = QUICK[kind]; if (!q) return; setMode(q[0]); run(q[0], q[1]); },
    isSheetOpen: () => !!sheet && store.getState().editorMode !== 'proposal',
    closeSheet
  }), [run, sheet, actions, store]); // eslint-disable-line react-hooks/exhaustive-deps

  const onDragHead = (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    const head = e.currentTarget; head.classList.add('dragging');
    const x0 = e.clientX, y0 = e.clientY, o0 = offset || { x: 0, y: 0 };
    const move = (ev) => setOffset({ x: o0.x + ev.clientX - x0, y: o0.y + ev.clientY - y0 });
    const up = () => { head.classList.remove('dragging'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const thinkingEl = (text) => <div className="thinking"><i /><i /><i /><span style={{ marginLeft: 6 }}>{text}</span></div>;

  let sheetEl = null;
  if (sheet?.kind === 'chat') {
    sheetEl = <>
      <SheetHead onDrag={onDragHead} onClose={closeSheet} title="Chat"><button className="icon-btn" aria-label="Clear chat" title="Clear history" onClick={() => { ChatStore.clear(pid); ui.toast('Chat cleared.'); }}><Icon name="trash" className="sm" /></button></SheetHead>
      <div className="ai-thread" id="ai-thread" ref={threadRef}>
        {!msgs.length ? <div className="ai-thread-empty">Ask anything about your system, or use /remember to save facts.</div> : msgs.map((mm) => (
          <div key={mm.id} className={`ai-msg ${mm.role === 'user' ? 'user' : 'model'}${mm.proposal ? ' proposal' : ''}`}>
            {mm.role === 'user' ? mm.text : <div dangerouslySetInnerHTML={{ __html: renderMarkdown(mm.text) }} />}
            <span className="ai-msg-time">{new Date(mm.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        ))}
        {thinking ? <div className="ai-msg model">{thinkingEl('Reading the system')}</div> : null}
      </div>
    </>;
  } else if (sheet?.kind === 'thinking') {
    sheetEl = <><SheetHead onDrag={onDragHead} onClose={closeSheet} title={sheet.title} /><div className="ai-sheet-body">{thinkingEl(sheet.text)}</div></>;
  } else if (sheet?.kind === 'info') {
    sheetEl = <><SheetHead onDrag={onDragHead} onClose={closeSheet} title={sheet.title} /><div className="ai-sheet-body"><p>{sheet.text}</p></div></>;
  } else if (sheet?.kind === 'error') {
    sheetEl = <><SheetHead onDrag={onDragHead} onClose={closeSheet} title="AI request failed" /><div className="ai-sheet-body"><p>{sheet.message} Your system is unchanged.</p></div>
      <div className="ai-sheet-foot"><span className="grow" /><button className="btn" onClick={sheet.retry}>Try again</button></div></>;
  } else if (sheet?.kind === 'memories') {
    const facts = MemoryStore.allFacts(pid);
    sheetEl = <><SheetHead onDrag={onDragHead} onClose={closeSheet} title="Memories" /><div className="ai-sheet-body"><ul className="mem-list">{facts.map((f) => (
      <li key={f.id} className="mem-item"><span className="mem-text">{f.text}</span><span className="mem-scope">{f.source === 'auto' ? 'auto' : 'pinned'}</span>
        <button className="mem-del" aria-label="Delete" onClick={() => { MemoryStore.removeFact(f.id, pid); ui.toast('Memory removed.'); }}><Icon name="x" className="sm" /></button></li>
    ))}</ul></div><div className="ai-sheet-foot"><span className="grow" /><button className="btn" onClick={() => setSheet(null)}>Done</button></div></>;
  } else if (sheet?.kind === 'proposal' && S.proposal) {
    sheetEl = <ProposalSheet proposal={S.proposal} note={sheet.note} head={<SheetHead onDrag={onDragHead} onClose={closeSheet} title="AI proposal" />} />;
  }

  return (
    <div className="ai-dock" id="aidock">
      {sheetEl ? <div className="ai-sheet draggable" id="ai-sheet" role="region" aria-label="AI response" aria-live="polite" style={offset ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined}>{sheetEl}</div> : null}
      <div className="ai-bar">
        <div className="ai-top">
          <div className="seg" id="ai-modes" role="group" aria-label="AI mode">
            {[['ask', 'Ask', 'Read-only questions'], ['plan', 'Plan', 'Propose changes for review'], ['build', 'Build', 'Apply changes; large ones are previewed']].map(([k, l, t]) => (
              <button key={k} data-mode={k} title={t} aria-pressed={mode === k ? 'true' : 'false'} onClick={() => setMode(k)}>{l}</button>
            ))}
          </div>
          {ctxInfo ? <span className="ai-ctx" id="ai-ctx" title="What the AI will see"><Icon name="sparkle" /><span>{ctxInfo.label}</span></span> : null}
        </div>
        <div className="ai-row">
          <textarea className="ai-input" id="ai-input" ref={inputRef} rows={1} aria-label="Message AI" value={input}
            placeholder={disabled ? 'AI isn’t included in your plan' : exhausted ? 'AI request allowance used up for this period' : PLACEHOLDER[mode]}
            disabled={disabled || exhausted}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } if (e.key === 'Escape') { e.currentTarget.blur(); ui.stage().focus(); } }} />
          <button className={`ai-send${busy ? ' stop' : ''}`} id="ai-send" aria-label={busy ? 'Stop' : 'Send'} disabled={!busy && !input.trim()} onClick={() => (busy ? stop() : submit())}>
            {busy ? <svg className="i" viewBox="0 0 20 20"><rect x="6" y="6" width="8" height="8" rx="1.5" fill="currentColor" stroke="none" /></svg> : <Icon name="arrowUp" />}
          </button>
        </div>
      </div>
    </div>
  );
});

function SheetHead({ title, onDrag, onClose, children }) {
  return (
    <div className="ai-sheet-head draggable" onPointerDown={onDrag}>
      <h4><Icon name="sparkle" className="sm" /><span>{title}</span></h4>
      {children}
      <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" className="sm" /></button>
    </div>
  );
}

/** Legacy AI.renderProposal: counts, per-operation checkboxes with reasons and skip errors, Apply. */
function ProposalSheet({ proposal: P, note, head }) {
  const { actions, store } = useEditor();
  const d = P.diff;
  const g = store.getState().graph;
  const temps = new Map(P.operations.filter((o) => o.op === 'createNode' && o.args.tempId).map((o) => [o.args.tempId, o.args.label]));
  const pretty = (text) => String(text)
    .replace(/(→ |Connect |")([A-Za-z0-9_-]+)(?=[ "")]|$)/g, (m, pre, id) => (temps.has(id) ? pre + temps.get(id) : m))
    .replace(/\b(n_[a-z0-9]+|e_[a-z0-9]+|m_[a-z0-9]+)\b/g, (id) => {
      const n = g.nodes.find((x) => x.id === id); if (n) return n.label;
      const m = g.modules.find((x) => x.id === id); if (m) return m.name;
      const e = g.edges.find((x) => x.id === id); if (e) { const a = g.nodes.find((x) => x.id === e.source), b = g.nodes.find((x) => x.id === e.target); return `${a ? a.label : '?'} → ${b ? b.label : '?'}`; }
      return id;
    });
  const valid = P.mask.filter((m, i) => m && P.results[i] && P.results[i].ok).length;
  return <>
    {head}
    <div className="ai-sheet-body">
      {P.summary ? <p>{P.summary}</p> : null}
      {note ? <p className="help">{note}</p> : null}
      <div className="prop-counts">
        <span className="pc-add">+ {d.nodesAdded.length} block{d.nodesAdded.length === 1 ? '' : 's'}</span>
        <span className="pc-add">+ {d.edgesAdded.length} connection{d.edgesAdded.length === 1 ? '' : 's'}</span>
        <span className="pc-mod">~ {d.nodesRenamed.length + d.nodesModified.length + d.edgesModified.length + d.edgesReconnected.length} modified</span>
        <span className="pc-del">− {d.nodesDeleted.length + d.edgesDeleted.length} removed</span>
      </div>
      <ul className="op-list">
        {P.operations.map((op, i) => {
          const r = P.results[i]; const ds = describeOp(op);
          const cls = ds.sign === '+' ? 'add' : ds.sign === '−' ? 'del' : 'mod';
          return (
            <li key={i} className={r && !r.ok ? 'invalid' : ''}>
              <input type="checkbox" checked={!!P.mask[i]} aria-label={`Include: ${ds.text}`} onChange={(e) => actions.toggleProposalOp(i, e.target.checked)} />
              <span className={`op-sign ${cls}`}>{ds.sign}</span>
              <div className="op-main"><div>{pretty(ds.text)}</div>{op.reason ? <div className="op-reason">{op.reason}</div> : null}{r && !r.ok && P.mask[i] ? <div className="op-err">Skipped: {r.error}</div> : null}</div>
            </li>
          );
        })}
      </ul>
    </div>
    <div className="ai-sheet-foot">
      <span className="grow">{valid} of {P.operations.length} selected</span>
      <button className="btn" onClick={() => actions.rejectProposal()}>Reject</button>
      <button className="btn primary" disabled={!valid} onClick={() => actions.applyProposal()}>{valid === P.operations.length ? 'Apply all' : 'Apply selected'}</button>
    </div>
  </>;
}

export default AIDock;

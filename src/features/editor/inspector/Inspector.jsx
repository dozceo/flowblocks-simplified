import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useEditor, timeAgo, keyActivate } from '../EditorContext.js';
import { useEditorStore } from '../state/useEditorStore.js';
import { Settings, useSettings } from '../settings.js';
import { diff, diffSummary, index as gIndex, moduleIO, searchNodes, SHAPE_NAMES, uid, visibleModel } from '../../../core/graph/index.js';
import { SHAPE_GLYPH, SHAPE_LABEL } from '../icons.js';
import { safeExternalUrl } from '../memory/url.js';
import Icon from '../Icon.jsx';
import { LinkedMentions, MemorySection } from '../memory/MemoryUI.jsx';

const KINDS = [['note', 'Note'], ['decision', 'Decision'], ['assumption', 'Assumption'], ['risk', 'Risk']];
const KIND_COLOR = { note: 'yellow', decision: 'indigo', assumption: 'orange', risk: 'red' };
const STATUSES = ['', 'planned', 'in progress', 'done', 'blocked'];
const REL_TYPES = ['', 'calls', 'reads', 'writes', 'emits event', 'subscribes', 'depends on', 'triggers', 'flows to', 'authenticates'];
const COLOR_SWATCHES = [['var(--red)', 'Red'], ['var(--orange)', 'Orange'], ['var(--yellow)', 'Yellow'], ['var(--green)', 'Green'], ['var(--teal)', 'Teal'], ['var(--accent)', 'Blue'], ['var(--indigo)', 'Indigo']];
const ALIGNS = [['auto', 'Auto'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['justify', 'Justify']];
const QUICK = [['explain', 'Explain'], ['problems', 'Find problems'], ['deps', 'Find dependencies'], ['simplify', 'Simplify'], ['missing', 'Add missing steps'], ['risks', 'Add risks'], ['document', 'Document'], ['alternative', 'Generate alternative']];

/* ---------- legacy Inspector primitives ---------- */
function Head({ icon, title, sub, cls }) {
  return <div className="insp-head"><div className={`ih-icon ${cls || ''}`}><Icon name={icon} className="lg" /></div><div style={{ minWidth: 0 }}><div className="ih-title">{title}</div>{sub ? <div className="ih-sub">{sub}</div> : null}</div></div>;
}
const GH = ({ children, right }) => <div className="group-h"><span>{children}</span>{right || null}</div>;
const fieldId = (field) => `insp-${field}`;
const Row = ({ label, stack, children, field }) => <div className={`row${stack ? ' stack' : ''}`}><label htmlFor={field ? fieldId(field) : undefined}>{label}</label>{children}</div>;
function Field({ field, value, onCommit, multiline, placeholder, ro, list, label }) {
  const [v, setV] = useState(value || '');
  const skipCommit = useRef(false);
  useEffect(() => setV(value || ''), [value]);
  const commit = () => {
    if (skipCommit.current) { skipCommit.current = false; return; }
    if (v !== (value || '')) onCommit(v);
  };
  const props = { id: fieldId(field), className: 'field', 'data-field': field, placeholder: placeholder || '', disabled: ro, 'aria-label': label || field, value: v,
    onChange: (e) => setV(e.target.value), onBlur: commit,
    onKeyDown: (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !multiline) e.currentTarget.blur();
      if (e.key === 'Escape') {
        // Reset then blur without committing — setState is async, so onBlur would otherwise see the
        // edited value and re-apply the cancelled change (legacy resets the DOM value before blur).
        skipCommit.current = true;
        setV(value || '');
        requestAnimationFrame(() => e.target.blur());
      }
    } };
  return multiline ? <textarea rows={3} {...props} /> : <input type="text" list={list} {...props} />;
}
function Select({ field, value, options, onCommit, ro }) {
  return <select id={fieldId(field)} className="field" data-field={field} disabled={ro} aria-label={field} value={value || ''} onChange={(e) => onCommit(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
}
function Seg({ options, value, onPick, ro }) {
  return <div className="seg" role="group">{options.map(([v, l]) => <button key={v} aria-pressed={v === value ? 'true' : 'false'} disabled={ro} onClick={() => { if (v !== value) onPick(v); }}>{l}</button>)}</div>;
}
function Swatches({ value, onPick, ro }) {
  const isCustom = value && !value.startsWith('var(');
  return (
    <div className="chips">
      <button type="button" className={`swatch${!value ? ' sel' : ''}`} title="Default" aria-label="Default color" disabled={ro} onClick={() => onPick(undefined)}><Icon name="x" className="sm" /></button>
      {COLOR_SWATCHES.map(([v, l]) => <button key={v} type="button" className={`swatch${value === v ? ' sel' : ''}`} title={l} aria-label={l} disabled={ro} style={{ background: v }} onClick={() => onPick(v)} />)}
      <input type="color" className={`swatch-custom${isCustom ? ' sel' : ''}`} disabled={ro} value={isCustom ? value : '#0071e3'} aria-label="Custom color" title="Custom color" onChange={(e) => onPick(e.target.value)} />
    </div>
  );
}
const StyleSection = ({ value, onPick, ro }) => <><GH>Style</GH><div className="inset"><Row label="Color"><Swatches value={value} onPick={onPick} ro={ro} /></Row></div></>;

/** Selection-aware inspector — legacy Inspector.render, view for view. */
export default function Inspector() {
  const { store } = useEditor();
  useSettings();
  const S = useEditorStore(store, useCallback((s) => ({
    graph: s.graph, rev: s.rev, selection: s.selection, ctx: s.context.activeModuleId, mode: s.editorMode, preview: s.preview, compare: s.compare, proposal: s.proposal
  }), []));
  if (!S.graph) return null;
  const g = S.mode === 'preview' && S.preview ? S.preview.graph : S.mode === 'proposal' && S.proposal?.union ? S.proposal.union : S.mode === 'compare' && S.compare ? S.compare.union : S.graph;
  const ro = S.mode !== 'live';
  const idx = gIndex(g);
  let body;
  if (S.mode === 'compare' && S.compare) body = <CompareView m={S.compare} />;
  else if (S.mode === 'proposal' && !S.selection.nodes.size && !S.selection.edges.size) body = <><Head icon="sparkle" title="Reviewing AI proposal" sub="Nothing is applied yet" /><p className="help" style={{ margin: '0 4px 12px' }}>The canvas is showing proposed changes. Nothing is applied until you approve it.</p></>;
  else if (S.selection.nodes.size === 1) { const n = idx.nodes.get([...S.selection.nodes][0]); body = n ? <NodeView key={n.id} g={g} idx={idx} n={n} ro={ro} /> : null; }
  else if (S.selection.nodes.size > 1) body = <MultiView g={g} idx={idx} ids={[...S.selection.nodes]} ro={ro} />;
  else if (S.selection.edges.size === 1) { const e = idx.edges.get([...S.selection.edges][0]); body = e ? <EdgeView key={e.id} g={g} idx={idx} e={e} ro={ro} /> : null; }
  else if (S.selection.group) { const gr = g.groups.find((x) => x.id === S.selection.group); body = gr ? <GroupView key={gr.id} g={g} idx={idx} gr={gr} ro={ro} /> : null; }
  else if (S.mode === 'preview' && S.preview) body = <VersionView v={S.preview.version} />;
  else body = <ProjectView g={g} ro={ro} ctx={S.ctx} />;
  return body;
}

/* ---------- node ---------- */
function NodeView({ g, idx, n, ro }) {
  const { actions, ui } = useEditor();
  const mod = idx.moduleByNode.get(n.id);
  const upd = (label, k) => (v) => actions.edit(label, (d) => { const x = d.nodes.find((q) => q.id === n.id); if (!x) return; x[k] = v; if (k === 'label') { x.label = v.trim() || x.label; const mm = d.modules.find((q) => q.nodeId === n.id); if (mm) mm.name = x.label; } if (k === 'status') x.statusChangedAt = Date.now(); });
  const sizer = ui.getSizer();
  const cur = sizer ? sizer(n, !!mod, mod ? (idx.children.get(mod.id) || []).length : 0) : { w: n.w || 160, h: n.h || 48 };
  const [wv, setWv] = useState(String(Math.round(cur.w))); const [hv, setHv] = useState(String(Math.round(cur.h)));
  useEffect(() => { setWv(String(Math.round(cur.w))); setHv(String(Math.round(cur.h))); }, [cur.w, cur.h]);
  const applySize = () => { const W = Math.max(60, parseInt(wv, 10) || 60), H = Math.max(36, parseInt(hv, 10) || 36); actions.edit('Resize block', (d) => { const x = d.nodes.find((q) => q.id === n.id); if (x) { x.w = W; x.h = H; } }); };
  const scale = typeof n.scale === 'number' && n.scale > 0 ? n.scale : 1;
  const [sv, setSv] = useState(Math.round(scale * 100));
  useEffect(() => setSv(Math.round(scale * 100)), [scale]);
  const numStyle = { width: 60, textAlign: 'center', height: 26, padding: '0 4px', fontVariantNumeric: 'tabular-nums' };
  const chipBtn = (on) => ({ padding: '1px 6px', fontSize: '10.5px', height: 22, borderRadius: 4, background: on ? 'var(--accent-soft)' : 'var(--fill-2)', color: on ? 'var(--accent)' : 'inherit' });
  const io = mod ? moduleIO(g, mod.id) : null;
  const ins = g.edges.filter((e) => e.target === n.id), outs = g.edges.filter((e) => e.source === n.id);
  const vm = visibleModel(g, ui.ctx());
  return <>
    <Head icon={mod ? 'cube' : SHAPE_GLYPH[n.shape] || 'g_rect'} title={n.label} sub={mod ? 'Module' : (n.type || SHAPE_LABEL[n.shape] || 'Block')} cls={mod ? 'module' : ''} />
    <GH>Details</GH>
    <div className="inset">
      <Row label="Name"><Field field="name" value={n.label} onCommit={upd('Rename block', 'label')} ro={ro} /></Row>
      <Row label="Description" stack><Field field="description" value={n.description} onCommit={upd('Edit description', 'description')} ro={ro} multiline placeholder="What this block is responsible for" /></Row>
      <Row label="Type"><Field field="type" value={n.type} onCommit={upd('Edit type', 'type')} ro={ro} list="type-options" placeholder="Service, database, UI…" /></Row>
      <Row label="Status"><Select field="status" value={n.status} options={STATUSES.map((s) => [s, s ? s[0].toUpperCase() + s.slice(1) : 'None'])} onCommit={upd('Change status', 'status')} ro={ro} /></Row>
      {mod ? null : <Row label="Shape"><Select field="shape" value={n.shape} options={SHAPE_NAMES.map((s) => [s, SHAPE_LABEL[s]])} onCommit={upd('Change shape', 'shape')} ro={ro} /></Row>}
      <Row label="Dimensions">
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span className="help">W:</span><input type="number" className="field" min="60" max="2000" step="5" value={wv} disabled={ro} style={numStyle} aria-label="Custom width in pixels" onChange={(e) => setWv(e.target.value)} onBlur={applySize} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') applySize(); }} />
          <span className="help">H:</span><input type="number" className="field" min="36" max="2000" step="5" value={hv} disabled={ro} style={numStyle} aria-label="Custom height in pixels" onChange={(e) => setHv(e.target.value)} onBlur={applySize} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') applySize(); }} />
          {(n.w || n.h) && !ro ? <button className="btn plain" type="button" style={{ height: 26, padding: '0 8px', fontSize: 11, color: 'var(--accent)' }} onClick={() => { actions.edit('Reset block size', (d) => { const x = d.nodes.find((q) => q.id === n.id); if (x) { delete x.w; delete x.h; } }); ui.toast('Block size reset to automatic'); }}>Auto</button> : null}
        </div>
      </Row>
      <Row label="Scale">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, width: '100%' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="range" className="field-range" min="40" max="300" step="5" value={sv} disabled={ro} style={{ flex: 1, accentColor: 'var(--accent)' }} aria-label="Node scale percentage"
              onChange={(e) => setSv(Number(e.target.value))} onPointerUp={() => actions.scaleSelection(Math.max(0.4, Math.min(3, sv / 100)), true)} onKeyUp={() => actions.scaleSelection(Math.max(0.4, Math.min(3, sv / 100)), true)} />
            <span className="help" style={{ width: 42, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{sv}%</span>
          </div>
          <div className="chips" style={{ marginTop: 4, gap: 4 }}>
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => <button key={s} type="button" className="btn plain" style={chipBtn(scale === s)} disabled={ro} onClick={() => actions.scaleSelection(s, true)}>{Math.round(s * 100)}%</button>)}
            {scale !== 1 ? <button type="button" className="btn plain" style={{ ...chipBtn(false), color: 'var(--accent)', background: undefined }} disabled={ro} onClick={() => actions.scaleSelection(1, true)}>Reset</button> : null}
          </div>
        </div>
      </Row>
      <Row label="Text align"><Seg options={ALIGNS} value={n.align || 'auto'} ro={ro} onPick={(v) => actions.edit('Change text align', (d) => { const x = d.nodes.find((q) => q.id === n.id); if (x) { if (v === 'auto') delete x.align; else x.align = v; } })} /></Row>
      <Row label="V-Align"><Seg options={[['middle', 'Middle'], ['top', 'Top'], ['bottom', 'Bottom']]} value={n.valign || 'middle'} ro={ro} onPick={(v) => actions.edit('Change vertical align', (d) => { const x = d.nodes.find((q) => q.id === n.id); if (x) { if (v === 'middle') delete x.valign; else x.valign = v; } })} /></Row>
      <Row label="Owner"><Field field="owner" value={n.owner} onCommit={upd('Edit owner', 'owner')} ro={ro} placeholder="Person or team" /></Row>
      <Row label="Tags"><TagEditor n={n} ro={ro} /></Row>
    </div>
    <StyleSection value={n.fillColor} ro={ro} onPick={(v) => actions.edit('Change block color', (d) => { const x = d.nodes.find((q) => q.id === n.id); if (v) x.fillColor = v; else delete x.fillColor; })} />
    {mod ? <>
      <GH>Module</GH>
      <div className="inset">
        <div className="row"><span className="lab">Contains</span><span className="val">{(idx.children.get(mod.id) || []).length} block{(idx.children.get(mod.id) || []).length === 1 ? '' : 's'}</span></div>
        <div className="row"><span className="lab">Inputs</span><span className="val">{io.inputs.length ? [...new Set(io.inputs.map((e) => idx.nodes.get(e.source)?.label))].join(', ') : 'None'}</span></div>
        <div className="row"><span className="lab">Outputs</span><span className="val">{io.outputs.length ? [...new Set(io.outputs.map((e) => idx.nodes.get(e.target)?.label))].join(', ') : 'None'}</span></div>
        <div className="row"><span className="lab">On canvas</span><Seg options={[['c', 'Collapsed'], ['e', 'Expanded']]} value={mod.collapsed ? 'c' : 'e'} ro={ro} onPick={(v) => actions.setModuleCollapsed(mod.id, v === 'c')} /></div>
        <div className="row"><span className="lab">Locked</span><Seg options={[['off', 'Off'], ['on', 'On']]} value={mod.locked ? 'on' : 'off'} ro={ro} onPick={(v) => actions.edit('Toggle module lock', (d) => { const m = d.modules.find((q) => q.id === mod.id); if (v === 'on') m.locked = true; else delete m.locked; })} /></div>
      </div>
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <button className="btn primary" style={{ flex: 1 }} onClick={() => ui.stage().goTo(mod.id)}>Open module</button>
        <button className="btn" disabled={ro} onClick={() => actions.dissolveModule(mod.id)}>Dissolve</button>
      </div>
      <button className="btn block" style={{ marginTop: 6 }} onClick={() => ui.exportModuleBundle(mod.id)}><Icon name="share" className="sm" />Export as portable module</button>
    </> : null}
    <Annotations g={g} targetType={mod ? 'module' : 'node'} targetId={n.id} ro={ro} />
    {Array.isArray(n.repoSources) && n.repoSources.length ? <><GH>Repository source</GH><div className="inset">{n.repoSources.map((s) => <a key={s.path} className="conn-row" href={safeExternalUrl(s.url) || undefined} target="_blank" rel="noopener noreferrer"><span>{s.path}</span><span className="lbl">↗</span></a>)}</div></> : null}
    <MemorySection targetType={mod ? 'module' : 'node'} targetId={n.id} ro={ro} targetNode={n} />
    <LinkedMentions graph={g} nodeId={n.id} />
    {ins.length || outs.length ? <>
      <GH>{`Connections (${ins.length} in, ${outs.length} out)`}</GH>
      <div className="inset">
        {[...ins, ...outs].map((e) => {
          const other = idx.nodes.get(e.source === n.id ? e.target : e.source);
          const external = other && !vm.rep.get(other.id);
          const activate = () => { if (vm.edges.some((x) => x.edgeId === e.id)) ui.stage().selectEdge(e.id); else if (other) ui.stage().reveal(other.id); };
          return <div key={e.id} className="conn-row" role="button" tabIndex={0} onClick={activate} onKeyDown={keyActivate(activate)}>
            <span className="dir">{e.source === n.id ? '→' : '←'}</span><span>{other ? other.label : '?'}</span>{e.label ? <span className="lbl">{e.label}</span> : null}
            {external ? <span className="lbl" style={{ color: 'var(--accent)' }}>↗ Reveal</span> : null}
          </div>;
        })}
      </div>
    </> : null}
    {!ro ? <><GH>Link elsewhere</GH><LinkElsewhere n={n} /></> : null}
    {!ro ? <><GH>Ask AI</GH><Quick /></> : null}
  </>;
}

function TagEditor({ n, ro }) {
  const { actions } = useEditor();
  const [v, setV] = useState('');
  return (
    <div className="chips">
      {(n.tags || []).map((t) => <span key={t} className="chip">{t}{ro ? null : <button aria-label={`Remove tag ${t}`} onClick={() => actions.edit('Remove tag', (d) => { const x = d.nodes.find((q) => q.id === n.id); x.tags = x.tags.filter((y) => y !== t); })}><Icon name="x" className="sm" /></button>}</span>)}
      {ro ? null : <input placeholder={n.tags && n.tags.length ? '' : 'Add tag'} aria-label="Add tag" data-field="tags" value={v} onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if ((e.key === 'Enter' || e.key === ',') && v.trim()) { e.preventDefault(); const t = v.trim().replace(/,$/, ''); setV(''); actions.edit('Add tag', (d) => { const x = d.nodes.find((q) => q.id === n.id); x.tags = [...new Set([...(x.tags || []), t])].slice(0, 12); }); }
          if (e.key === 'Backspace' && !v && n.tags && n.tags.length) actions.edit('Remove tag', (d) => { const x = d.nodes.find((q) => q.id === n.id); x.tags = x.tags.slice(0, -1); });
        }} />}
    </div>
  );
}

function LinkElsewhere({ n }) {
  const { actions, store, ui } = useEditor();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef(null);
  useEffect(() => { setOpen(false); setQ(''); }, [n.id]);
  useEffect(() => { if (open) requestAnimationFrame(() => ref.current?.focus()); }, [open]);
  if (!open) return <div className="inset"><button className="btn block" type="button" onClick={() => setOpen(true)}>Link elsewhere…</button></div>;
  const hits = q.trim() ? searchNodes(store.getState().graph, q.trim(), 8).filter((r) => r.node.id !== n.id) : [];
  return (
    <div>
      <div className="inset"><input ref={ref} className="field" placeholder="Search all blocks by name…" aria-label="Search blocks to link" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setOpen(false); }} /></div>
      {q.trim() ? <div className="inset">
        {!hits.length ? <div className="empty-hint">No matches.</div> : hits.map((r) => (
          <div key={r.node.id} className="conn-row" role="button" tabIndex={0} onClick={() => { const id = actions.connect(n.id, r.node.id); if (id) ui.markDraw(id); setOpen(false); setQ(''); }}>
            <span><Icon name={r.isMod ? 'cube' : SHAPE_GLYPH[r.node.shape] || 'g_rect'} className="sm" /></span><span>{r.node.label}</span>{r.sub ? <span className="lbl">{r.sub}</span> : null}
          </div>
        ))}
      </div> : null}
    </div>
  );
}

function Quick({ multi }) {
  const { ui } = useEditor();
  const acts = QUICK.slice(); if (multi) acts.splice(3, 0, ['module', 'Create module']);
  return <div className="quick">{acts.map(([k, l]) => <button key={k} onClick={() => ui.aiQuick(k)}><Icon name="sparkle" />{l}</button>)}</div>;
}

/* ---------- annotations (notes / decisions / assumptions / risks) ---------- */
function Annotations({ g, targetType, targetId, ro }) {
  const { actions, store, ui } = useEditor();
  const form = ui.annForm;
  const notes = g.notes.filter((x) => (targetType === 'project' ? x.targetType === 'project' : x.targetId === targetId && x.targetType === targetType) || (targetType === 'module' && x.targetId === targetId));
  const latestName = () => { const nv = store.getState().versions.filter((v) => !v.auto); return nv.length ? nv[nv.length - 1].name : 'Draft'; };
  const save = (kind, existing, title, body) => {
    const t = title.trim(); if (!t) return false;
    ui.setAnnForm(null);
    actions.edit(existing ? 'Edit annotation' : `Add ${kind}`, (d) => {
      if (existing) { const x = d.notes.find((q) => q.id === existing.id); if (x) { x.title = t; x.body = body; } }
      else d.notes.push({ id: uid('note'), kind, title: t.slice(0, 140), body: body.slice(0, 4000), targetType, targetId: targetType === 'project' ? null : targetId, createdVersion: latestName(), createdAt: Date.now() });
    });
    return true;
  };
  const showNew = form && form.kind && (form.target === targetId || (targetType === 'project' && form.target == null));
  return <>
    <GH>{targetType === 'project' ? 'System notes' : 'Notes and decisions'}</GH>
    {notes.length || showNew ? <div className="inset">
      {notes.map((nt) => form && form.editId === nt.id
        ? <AnnForm key={nt.id} kind={nt.kind} existing={nt} onCancel={() => ui.setAnnForm(null)} onSave={(t, b) => save(nt.kind, nt, t, b)} />
        : (
          <div key={nt.id} className="ann">
            <div className={`ann-kind k-${nt.kind}`}><i />{KINDS.find((k) => k[0] === nt.kind)?.[1] || nt.kind}</div>
            <div className="ann-title">{nt.title}</div>{nt.body ? <div className="ann-body">{nt.body}</div> : null}
            <div className="ann-meta">{nt.createdVersion ? `Added in ${nt.createdVersion}, ` : ''}{timeAgo(nt.createdAt)}</div>
            {ro ? null : <div className="ann-actions">
              <button className="icon-btn" aria-label="Edit" title="Edit" onClick={() => ui.setAnnForm({ editId: nt.id })}><Icon name="note" className="sm" /></button>
              <button className="icon-btn" aria-label="Delete" title="Delete" onClick={() => actions.edit('Delete annotation', (d) => { d.notes = d.notes.filter((q) => q.id !== nt.id); })}><Icon name="trash" className="sm" /></button>
            </div>}
          </div>
        ))}
      {showNew ? <AnnForm kind={form.kind} onCancel={() => ui.setAnnForm(null)} onSave={(t, b) => save(form.kind, null, t, b)} /> : null}
    </div> : null}
    {ro ? null : <div className="ann-add">{KINDS.map(([k, l]) => <button key={k} className="btn" onClick={() => ui.setAnnForm({ kind: k, target: targetType === 'project' ? null : targetId })}><i className={`b-${k}`} style={{ background: `var(--${KIND_COLOR[k]})` }} />{l}</button>)}</div>}
  </>;
}
function AnnForm({ kind, existing, onCancel, onSave }) {
  const [t, setT] = useState(existing ? existing.title : '');
  const [b, setB] = useState(existing ? existing.body : '');
  const ref = useRef(null);
  useEffect(() => { requestAnimationFrame(() => ref.current?.focus()); }, []);
  const ph = kind === 'decision' ? 'Decision, e.g. Use Firebase Authentication' : kind === 'risk' ? 'What could go wrong' : kind === 'assumption' ? 'What you are assuming is true' : 'Title';
  return (
    <div className="ann-form">
      <div className={`ann-kind k-${kind}`}><i />{KINDS.find((k) => k[0] === kind)?.[1]}</div>
      <input ref={ref} className="field" style={{ background: 'var(--fill-3)', padding: '0 8px' }} placeholder={ph} value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); if (!onSave(t, b)) ref.current?.focus(); } }} />
      <textarea className="field" rows={3} style={{ background: 'var(--fill-3)', padding: '6px 8px' }} placeholder={kind === 'decision' ? 'Reason' : 'Details'} value={b} onChange={(e) => setB(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      <div className="row-btns"><button className="btn" onClick={onCancel}>Cancel</button><button className="btn primary" onClick={() => { if (!onSave(t, b)) ref.current?.focus(); }}>{existing ? 'Save' : 'Add'}</button></div>
    </div>
  );
}

/* ---------- multi / edge / group ---------- */
function MultiView({ g, idx, ids, ro }) {
  const { actions, ui } = useEditor();
  const set = new Set(ids);
  const names = ids.slice(0, 4).map((id) => idx.nodes.get(id)?.label).join(', ') + (ids.length > 4 ? ` and ${ids.length - 4} more` : '');
  const internal = g.edges.filter((e) => set.has(e.source) && set.has(e.target)).length;
  const tinyBtn = { padding: '2px 8px', fontSize: 11, height: 24, borderRadius: 4, background: 'var(--fill-2)' };
  return <>
    <Head icon="group" title={`${ids.length} blocks selected`} sub={`${internal} connection${internal === 1 ? '' : 's'} between them`} />
    <p className="help" style={{ margin: '0 4px 12px' }}>{names}</p>
    {!ro ? <>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <button className="btn primary" onClick={() => actions.createModule()}><Icon name="cube" className="sm" />Create module</button>
        <button className="btn" onClick={() => ui.createGroup()}><Icon name="group" className="sm" />Group</button>
        <button className="btn" onClick={() => actions.duplicateSelection()}><Icon name="duplicate" className="sm" />Duplicate</button>
        <button className="btn danger" onClick={() => actions.deleteSelection()}><Icon name="trash" className="sm" />Delete</button>
      </div>
      <GH>Text Alignment</GH>
      <div className="inset">
        <Row label="Align"><Seg options={ALIGNS} value="auto" onPick={(v) => actions.editNodes('Align selected blocks', ids, (x) => { if (v === 'auto') delete x.align; else x.align = v; })} /></Row>
        <Row label="V-Align"><Seg options={[['middle', 'Middle'], ['top', 'Top'], ['bottom', 'Bottom']]} value="middle" onPick={(v) => actions.editNodes('Vertical align selected blocks', ids, (x) => { if (v === 'middle') delete x.valign; else x.valign = v; })} /></Row>
      </div>
      <GH>Transform &amp; Scale</GH>
      <div className="inset">
        <Row label="Scale"><div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => <button key={s} type="button" className="btn plain" style={tinyBtn} onClick={() => actions.scaleSelection(s, true)}>{Math.round(s * 100)}%</button>)}
          <button type="button" className="btn plain" style={{ ...tinyBtn, background: undefined, color: 'var(--accent)' }} onClick={() => actions.scaleSelection(1, true)}>Reset</button>
        </div></Row>
        <Row label="Repel / Declutter"><button type="button" className="btn" style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }} onClick={() => ui.stage().declutter(ids)}><Icon name="magnet" className="sm" />Repel overlapping blocks (⇧M)</button></Row>
      </div>
      <GH>Ask AI about the selection</GH><Quick multi />
    </> : null}
  </>;
}

function EdgeView({ g, idx, e, ro }) {
  const { actions, ui } = useEditor();
  const a = idx.nodes.get(e.source), b = idx.nodes.get(e.target);
  const upd = (label, k) => (v) => actions.edit(label, (d) => { const x = d.edges.find((q) => q.id === e.id); if (x) x[k] = v; });
  const style = e.bidir ? 'both' : e.head === 'none' ? 'none' : 'arrow';
  return <>
    <Head icon="link" title={`${a ? a.label : '?'} → ${b ? b.label : '?'}`} sub={e.relationshipType || 'Connection'} />
    <GH>Connection</GH>
    <div className="inset">
      <div className="row"><span className="lab">From</span><button className="btn plain" style={{ padding: 0 }} onClick={() => a && ui.stage().reveal(a.id)}>{a ? a.label : '?'}</button></div>
      <div className="row"><span className="lab">To</span><button className="btn plain" style={{ padding: 0 }} onClick={() => b && ui.stage().reveal(b.id)}>{b ? b.label : '?'}</button>
        {ro ? null : <button className="icon-btn" style={{ marginLeft: 'auto' }} title="Reverse direction" aria-label="Reverse direction" onClick={() => { actions.edit('Reverse connection', (d) => { const x = d.edges.find((q) => q.id === e.id); [x.source, x.target] = [x.target, x.source]; }); ui.markDraw(e.id); }}><Icon name="swap" /></button>}</div>
      <Row label="Label"><Field field="edge-label" value={e.label} onCommit={upd('Edit label', 'label')} ro={ro} placeholder="What flows here" /></Row>
      <Row label="Relation"><Select field="relationshipType" value={e.relationshipType} options={REL_TYPES.map((r) => [r, r ? r[0].toUpperCase() + r.slice(1) : 'Unspecified'])} onCommit={upd('Change relationship', 'relationshipType')} ro={ro} /></Row>
      <Row label="Line"><Seg options={[['solid', 'Solid'], ['dotted', 'Dotted'], ['thick', 'Thick']]} value={e.stroke === 'invisible' ? 'solid' : e.stroke} onPick={upd('Change line style', 'stroke')} ro={ro} /></Row>
      <Row label="Ends"><Seg options={[['arrow', 'Arrow'], ['both', 'Both'], ['none', 'None']]} value={style} ro={ro} onPick={(v) => actions.edit('Change arrow', (d) => { const x = d.edges.find((q) => q.id === e.id); x.bidir = v === 'both'; x.head = v === 'none' ? 'none' : 'arrow'; })} /></Row>
      <Row label="Route"><Seg options={[['auto', 'Auto'], ['curved', 'Curved'], ['straight', 'Straight']]} value={e.arrowStyle || 'auto'} ro={ro} onPick={(v) => actions.edit('Change arrow routing', (d) => { const x = d.edges.find((q) => q.id === e.id); if (x) { if (v === 'auto') delete x.arrowStyle; else x.arrowStyle = v; } })} /></Row>
      <Row label="Description" stack><Field field="edge-description" value={e.description} onCommit={upd('Edit description', 'description')} ro={ro} multiline placeholder="Protocol, payload, frequency…" /></Row>
    </div>
    <StyleSection value={e.colorOverride} ro={ro} onPick={(v) => actions.edit('Change connection color', (d) => { const x = d.edges.find((q) => q.id === e.id); if (v) x.colorOverride = v; else delete x.colorOverride; })} />
    <Annotations g={g} targetType="edge" targetId={e.id} ro={ro} />
    {!ro ? <button className="btn danger block" style={{ marginTop: 14 }} onClick={() => actions.deleteSelection()}>Delete connection</button> : null}
  </>;
}

function GroupView({ g, idx, gr, ro }) {
  const { actions, ui, store } = useEditor();
  const members = new Set(gr.nodeIds || []);
  const boundary = g.edges.filter((e) => members.has(e.source) !== members.has(e.target));
  const inbound = boundary.filter((e) => members.has(e.target)), outbound = boundary.filter((e) => members.has(e.source));
  const centred = { width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 };
  return <>
    <Head icon="group" title={gr.name} sub={`Group of ${gr.nodeIds.length} block${gr.nodeIds.length === 1 ? '' : 's'}`} />
    {boundary.length ? <><GH>{`Boundary connections (${inbound.length} in, ${outbound.length} out)`}</GH><div className="inset">
      {boundary.slice(0, 24).map((e) => { const other = idx.nodes.get(members.has(e.source) ? e.target : e.source); const activate = () => ui.stage().reveal(other ? other.id : e.source); return <div key={e.id} className="conn-row" role="button" tabIndex={0} onClick={activate} onKeyDown={keyActivate(activate)}><span className="dir">{members.has(e.source) ? '→' : '←'}</span><span>{other ? other.label : '?'}</span>{e.label ? <span className="lbl">{e.label}</span> : null}</div>; })}
    </div></> : null}
    <div className="inset"><Row label="Name"><Field field="group-name" value={gr.name} ro={ro} onCommit={(v) => actions.edit('Rename group', (d) => { const x = d.groups.find((q) => q.id === gr.id); if (x && v.trim()) x.name = v.trim(); })} /></Row></div>
    <StyleSection value={gr.color} ro={ro} onPick={(v) => actions.edit('Change group color', (d) => { const x = d.groups.find((q) => q.id === gr.id); if (v) x.color = v; else delete x.color; })} />
    <div className="inset"><Row label="Shadow"><Seg options={[['off', 'Off'], ['on', 'On']]} value={gr.shadow ? 'on' : 'off'} ro={ro} onPick={(v) => actions.edit('Toggle group shadow', (d) => { const x = d.groups.find((q) => q.id === gr.id); if (v === 'on') x.shadow = true; else delete x.shadow; })} /></Row></div>
    {ro ? null : <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
      <button className="btn primary" style={{ flex: 1 }} onClick={() => actions.convertGroupToModule(gr.id)}>Convert to module</button>
      <button className="btn" onClick={() => { actions.edit('Ungroup', (d) => { d.groups = d.groups.filter((x) => x.id !== gr.id); }); store.clearSelection(); }}>Ungroup</button>
    </div>}
    {!ro && g.groups.length > 1 ? <div style={{ marginTop: 8 }}><button className="btn" style={centred} onClick={() => actions.convertAllGroupsToModules()}><Icon name="cube" className="sm" />{`Convert all ${g.groups.length} groups to modules`}</button></div> : null}
    {ro ? null : <div style={{ marginTop: 8 }}><button className="btn" style={centred} onClick={() => ui.stage().declutter(gr.nodeIds)}><Icon name="magnet" className="sm" />Declutter group (⇧M)</button></div>}
    <MemorySection targetType="group" targetId={gr.id} ro={ro} />
    <p className="help" style={{ margin: '10px 4px' }}>Groups become Mermaid subgraphs. Modules also package their blocks into one collapsible unit.</p>
  </>;
}

/* ---------- project / version / compare ---------- */
function ProjectView({ g, ro, ctx }) {
  const { actions, ui, store } = useEditor();
  const mods = g.modules.length;
  const findings = actions.findings();
  const fs = Number(Settings.get('canvasFontSize')) || 13;
  const gh = g.metadata && g.metadata.github;
  const ghLink = gh && gh.owner && gh.repo && gh.branch ? `https://github.com/${gh.owner}/${gh.repo}/tree/${gh.branch}` : null;
  return <>
    <Head icon="tree" title={g.project.name} sub={ctx ? `Inside ${(g.modules.find((m) => m.id === ctx) || {}).name}` : 'System overview'} />
    <div className="inset stats">
      <div><b>{g.nodes.length - mods}</b><span>Blocks</span></div>
      <div><b>{g.edges.length}</b><span>Connections</span></div>
      <div><b>{mods}</b><span>Modules</span></div>
    </div>
    {gh ? <><GH>GitHub source</GH><div className="inset">
      <div className="row"><span className="lab">Repository</span><span className="val">{ghLink ? <a href={ghLink} target="_blank" rel="noopener noreferrer">{`${gh.owner}/${gh.repo}`}</a> : `${gh.owner || ''}/${gh.repo || ''}`}</span></div>
      {gh.branch ? <div className="row"><span className="lab">Branch</span><span className="val">{gh.branch}</span></div> : null}
      {gh.lastAnalyzedAt ? <div className="row"><span className="lab">Last analyzed</span><span className="val">{new Date(gh.lastAnalyzedAt).toLocaleDateString()}</span></div> : null}
    </div></> : null}
    <GH>Layout</GH>
    <div className="inset">
      <Row label="Direction"><Seg options={[['LR', 'Left→Right'], ['TB', 'Top↓Bottom']]} value={['LR', 'RL'].includes(g.board.direction) ? 'LR' : 'TB'} ro={ro} onPick={(v) => ui.stage().autoLayout(v)} /></Row>
      <Row label="Strategy"><Select field="layout-alg" value="smart" ro={ro} onCommit={(v) => ui.stage().autoLayout(null, { algorithm: v })}
        options={[['smart', 'Smart Auto'], ['layered', 'Layered Flow'], ['tree', 'Compact Tree'], ['radial', 'Radial'], ['swimlanes', 'Swimlanes'], ['modules', 'Module Overview'], ['cluster', 'Clustered Network'], ['pack', 'Grid / Pack']]} /></Row>
      <Row label="Arrows"><Seg options={[['curved', 'Curved'], ['straight', 'Adaptive straight']]} value={g.board.arrowStyle || Settings.get('arrowStyle') || 'curved'} ro={ro} onPick={(v) => ui.setArrowStyle(v)} /></Row>
    </div>
    <GH>Canvas Typography</GH>
    <div className="inset">
      <Row label="Font size"><div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
        <input type="range" min="9" max="48" step="1" value={fs} style={{ flex: 1, accentColor: 'var(--accent)' }} onChange={(e) => Settings.set('canvasFontSize', Number(e.target.value))} aria-label="Canvas font size" />
        <span className="val" style={{ minWidth: 38, textAlign: 'right' }}>{fs}px</span>
      </div></Row>
      <Row label="Align"><Seg options={ALIGNS} value={Settings.get('canvasFontAlign') || 'auto'} ro={ro} onPick={(v) => Settings.set('canvasFontAlign', v)} /></Row>
      <Row label="Box fit"><Seg options={[['compact', 'Compact'], ['normal', 'Normal'], ['spacious', 'Spacious']]} value={Settings.get('canvasBoxFit') || 'normal'} ro={ro} onPick={(v) => Settings.set('canvasBoxFit', v)} /></Row>
    </div>
    <GH right={ro ? null : <button className="btn plain" style={{ height: 20, fontSize: 12 }} onClick={() => ui.aiRun('ask', 'Review this system’s structure. Point out likely bottlenecks, single points of failure, unclear boundaries and missing failure paths. Treat each as something to verify.')}>Review with AI</button>}>Structural checks</GH>
    {!findings.length ? <div className="inset"><div className="empty-hint">{g.nodes.length ? 'No structural issues detected. These checks are heuristics, not a verdict.' : 'Add blocks to see structural checks.'}</div></div> : <>
      <div className="inset">
        {findings.map((f, i) => {
          const activate = () => {
            if (!f.ids.length) return;
            const st = ui.stage();
            if (f.ids.every((id) => st.isVisible(id))) { store.select(f.ids); st.fit(true, f.ids); } else st.reveal(f.ids[0]);
          };
          return (
          <div key={i} className="finding" role="button" tabIndex={0} onClick={activate} onKeyDown={keyActivate(activate)}>
            <span className={`sev sev-${f.severity}`} /><div><div className="f-title">{f.title}</div><div className="f-detail">{f.detail}</div></div>
          </div>
          );
        })}
      </div>
      <p className="help" style={{ margin: '6px 4px 0' }}>Heuristic suggestions. Some loops and end points are intentional.</p>
    </>}
    <Annotations g={g} targetType="project" targetId={null} ro={ro} />
  </>;
}

function VersionView({ v }) {
  const { store, ui } = useEditor();
  const g = store.getState().graph;
  const d = diff(v.snapshot, g);
  const notes = g.notes.filter((n) => n.targetType === 'version' && n.targetId === v.id);
  return <>
    <Head icon="bookmark" title={v.name} sub={v.auto ? 'Automatic snapshot' : 'Saved version'} />
    <div className="inset">
      <div className="row"><span className="lab">Saved</span><span className="val">{new Date(v.timestamp).toLocaleString()}</span></div>
      <div className="row"><span className="lab">Blocks</span><span className="val">{v.snapshot.nodes.length}</span></div>
      {v.description ? <div className="row stack"><label>Description</label><div>{v.description}</div></div> : null}
    </div>
    <GH>Since this version</GH>
    <div className="diff-summary">{diffSummary(v.snapshot, g, d)}</div>
    <GH right={<button className="btn plain" style={{ height: 20, fontSize: 12 }} onClick={() => ui.prompt(`Add a note to ${v.name}`, '', 'What should someone know about this version?').then((t) => { if (t) store.commit('Add version note', (gg) => { gg.notes.push({ id: uid('note'), kind: 'note', title: t, body: '', targetType: 'version', targetId: v.id, createdVersion: v.name, createdAt: Date.now() }); }); })}>Add</button>}>Version notes</GH>
    {notes.length ? <div className="inset">{notes.map((nt) => <div key={nt.id} className="ann"><div className={`ann-kind k-${nt.kind}`}><i />{nt.kind}</div><div className="ann-title">{nt.title}</div>{nt.body ? <div className="ann-body">{nt.body}</div> : null}</div>)}</div> : null}
  </>;
}

function CompareView({ m }) {
  const { ui } = useEditor();
  const d = m.diff;
  const A = gIndex(m.a), B = gIndex(m.b);
  const nm = (id) => (B.nodes.get(id) || A.nodes.get(id) || {}).label;
  const en = (id, G) => { const e = G.edges.get(id); return e ? `${(G.nodes.get(e.source) || {}).label} → ${(G.nodes.get(e.target) || {}).label}` : id; };
  const rows = [];
  d.nodesAdded.forEach((id) => rows.push(['+', 'add', `Block ${nm(id)}`]));
  d.nodesDeleted.forEach((id) => rows.push(['−', 'del', `Block ${nm(id)}`]));
  d.nodesRenamed.forEach((r) => rows.push(['~', 'mod', `Renamed ${r.from} to ${r.to}`]));
  d.nodesModified.forEach((r) => rows.push(['~', 'mod', `${nm(r.id)}: ${r.fields.join(', ')}`]));
  d.edgesAdded.forEach((id) => rows.push(['+', 'add', en(id, B)]));
  d.edgesDeleted.forEach((id) => rows.push(['−', 'del', en(id, A)]));
  d.edgesReconnected.forEach((id) => rows.push(['~', 'mod', `Rewired ${en(id, B)}`]));
  d.modulesAdded.forEach((id) => rows.push(['+', 'add', `Module ${B.modules.get(id).name}`]));
  d.modulesChanged.forEach((id) => rows.push(['~', 'mod', `Module ${B.modules.get(id).name} changed`]));
  d.notesAdded.forEach(() => rows.push(['+', 'add', 'Annotation added']));
  d.notesDeleted.forEach(() => rows.push(['−', 'del', 'Annotation removed']));
  return <>
    <Head icon="compare" title={`${m.aName} to ${m.bName}`} sub="Structural comparison" />
    <div className="diff-cols">
      <div><b style={{ color: 'var(--green)' }}>+{d.nodesAdded.length + d.edgesAdded.length}</b><div className="help">Added</div></div>
      <div><b style={{ color: 'var(--orange)' }}>{d.nodesRenamed.length + d.nodesModified.length + d.edgesModified.length + d.edgesReconnected.length + d.modulesChanged.length}</b><div className="help">Changed</div></div>
      <div><b style={{ color: 'var(--red)' }}>−{d.nodesDeleted.length + d.edgesDeleted.length}</b><div className="help">Removed</div></div>
    </div>
    <GH>Summary</GH>
    <div className="diff-summary" id="diff-summary">{m.summary}</div>
    <button className="btn block" style={{ marginTop: 8 }} onClick={() => ui.aiRun('ask', `Explain the difference between ${m.aName} and ${m.bName} in plain language: ${m.summary}`)}><Icon name="sparkle" className="sm" />Explain with AI</button>
    {rows.length ? <><GH>Changes</GH><ul className="op-list">{rows.slice(0, 80).map(([s, c, t], i) => <li key={i}><span className={`op-sign ${c}`}>{s}</span><div className="op-main">{t}</div></li>)}</ul></>
      : <p className="empty-hint">{d.nodesMoved.length ? 'Only positions changed.' : 'These versions are identical.'}</p>}
  </>;
}

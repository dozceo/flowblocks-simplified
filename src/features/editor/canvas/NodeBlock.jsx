import React, { memo } from 'react';
import Icon from '../Icon.jsx';
import { SHAPE_GLYPH } from '../icons.js';

const ST_CLASS = { planned: 'st-planned', 'in progress': 'st-progress', done: 'st-done', blocked: 'st-blocked' };
const DIFF_TAG = { added: 'New', removed: 'Removed', modified: 'Changed' };
const RESIZE = [['nw', 'Resize top-left'], ['n', 'Resize top'], ['ne', 'Resize top-right'], ['e', 'Resize right'], ['se', 'Resize bottom-right'], ['s', 'Resize bottom'], ['sw', 'Resize bottom-left'], ['w', 'Resize left']];

/** One block, in the legacy editor's exact markup (Canvas.renderNodes). Positioned with a
 * translate3d so moving it never triggers layout. Memoised on primitives so dragging one block
 * doesn't re-render the others. */
const NodeBlock = memo(function NodeBlock({
  id, label, shape, type, status, tags, align, valign, fillColor, scale, custom,
  x, y, w, h, isModule, kids, annKey, ext, diff, multiline,
  sel, dim, flags, enterDelay
}) {
  const pill = shape === 'stadium' || shape === 'circle' || shape === 'dcircle';
  const cls = ['blk', isModule && 'module', pill ? 's-pill' : shape === 'round' ? 's-round' : shape === 'subroutine' ? 's-sub' : '',
    diff, custom && 'custom-sized', `align-${align}`, `valign-${valign || 'middle'}`, multiline ? 'is-multiline' : 'is-single-line',
    sel && 'sel', dim && 'dim', flags].filter(Boolean).join(' ');
  const meta = [];
  if (isModule) meta.push(<span key="k">{kids || 0} block{kids === 1 ? '' : 's'}</span>);
  if (status) meta.push(<span key="s" className={`st ${ST_CLASS[status] || ''}`}><i />{status}</span>);
  if (type && !isModule) meta.push(<span key="t">{type}</span>);
  (tags || []).slice(0, 2).forEach((t) => meta.push(<span key={`g${t}`} className="tag">{t}</span>));
  if (ext) meta.push(<span key="x" className="ext-link" title={`${ext} connection${ext === 1 ? '' : 's'} to other modules`}>↗ {ext} external</span>);
  // annKey is "note|decision|assumption|risk" counts — a primitive so memo survives re-renders.
  const annParts = annKey ? annKey.split('|').map(Number) : null;
  const ann = annParts ? { note: annParts[0], decision: annParts[1], assumption: annParts[2], risk: annParts[3] } : null;
  const badges = ann ? ['note', 'decision', 'assumption', 'risk'].filter((k) => ann[k]) : [];
  const style = { width: w, height: h, transform: `translate3d(${x - w / 2}px, ${y - h / 2}px, 0)`, '--node-scale': scale };
  if (fillColor) style['--blk-fill'] = fillColor;
  if (enterDelay != null) style.animationDelay = `${enterDelay}ms`;
  return (
    <div className={cls} data-id={id} tabIndex={0} role="button" aria-pressed={sel ? 'true' : 'false'} style={style}
      aria-label={`${isModule ? 'Module' : 'Block'} ${label}${type ? `, ${type}` : ''}`}>
      {diff ? <span className="diff-tag">{DIFF_TAG[diff]}</span> : null}
      <div className="blk-top"><Icon name={isModule ? 'cube' : SHAPE_GLYPH[shape] || 'g_rect'} className="blk-glyph" /><div className="blk-title">{label}</div></div>
      {meta.length ? <div className="blk-meta">{meta}</div> : null}
      {badges.length ? <div className="blk-badges">{badges.map((k) => <span key={k} className={`b-${k}`} title={`${ann[k]} ${k}${ann[k] > 1 ? 's' : ''}`}>{ann[k]}</span>)}</div> : null}
      {isModule ? <button className="mod-open" data-act="enter" tabIndex={-1} aria-label={`Open module ${label}`}><Icon name="chevR" className="sm" /></button> : null}
      {['r', 'b', 'l', 't'].map((s) => <button key={s} className={`h-plus ${s}`} data-side={s} tabIndex={-1} aria-label="Add connected block"><Icon name="plus" /></button>)}
      {RESIZE.map(([d, l]) => <button key={d} className={`h-resize ${d}`} data-resize={d} tabIndex={-1} aria-label={l} />)}
    </div>
  );
});

export default NodeBlock;

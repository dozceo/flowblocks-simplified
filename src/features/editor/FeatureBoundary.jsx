import React from 'react';
import { track } from '../../services/telemetry.js';

/** 'The AI assistant' → 'ai_assistant' (a token, never content). */
const featureToken = (name) => String(name || 'unknown').toLowerCase().replace(/^(the|this) /, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/**
 * Error boundary for one editor feature area (sidebar, inspector, AI dock, 3D layer, sheets…). A
 * render crash in one of them used to unmount the whole app through the root boundary; now only
 * that area is replaced by a small notice with "Try again", while the canvas, the store and
 * autosave keep running. The graph itself is never touched by a UI crash.
 *
 * props: name (shown to the user), as (wrapper element for the fallback, so layout holds),
 *        className/id (applied to the fallback wrapper), compact (one-line fallback),
 *        resetKey (a change clears the error without remounting healthy children — e.g. the
 *        open dialog's kind), onError(error, info, name) (logging hook),
 *        fallback(retry) (custom fallback instead of the built-in notice).
 */
export default class FeatureBoundary extends React.Component {
  state = { error: null };

  static getDerivedStateFromError(error) { return { error }; }

  componentDidCatch(error, info) {
    try { console.error(`[editor] ${this.props.name} crashed`, error, info?.componentStack); } catch { /* logging never throws */ }
    try { this.props.onError?.(error, info, this.props.name); } catch { /* ditto */ }
    track('feature_crash', { feature: featureToken(this.props.name) });
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  retry = () => this.setState({ error: null });

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(this.retry);
    const { name, as: Tag = 'div', className = '', id, compact } = this.props;
    return (
      <Tag className={`fb-feature-error${compact ? ' compact' : ''} ${className}`.trim()} id={id} role="alert">
        <span>{name} hit a problem and was closed. Your system is unchanged.</span>
        <button type="button" className="btn sm" onClick={this.retry}>Try again</button>
      </Tag>
    );
  }
}

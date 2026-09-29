import React from 'react';
import Button from './ui/Button.jsx';
import StatePage from './ui/StatePage.jsx';

/** A lazy route chunk 404s when the dev server restarted (new file hashes) or a deploy replaced
 * the build the tab already loaded (old chunk names gone). Neither is a real app error — the fix
 * is just "load the current page" — so this reloads once automatically instead of showing a
 * scary crash screen. The sessionStorage guard stops a reload loop if the reload hits the same
 * stale chunk again (e.g. a dev server that's still mid-restart). */
const CHUNK_ERROR = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i;
const RELOAD_GUARD_KEY = 'fb.chunkReloadAt';

function isChunkLoadError(error) {
  return CHUNK_ERROR.test(String(error?.message || ''));
}

export default class ErrorBoundary extends React.Component {
  state = { error: null, reloading: false };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) {
    console.error('FlowBlocks shell error', error, info);
    if (!isChunkLoadError(error)) return;
    let last = 0;
    try { last = Number(sessionStorage.getItem(RELOAD_GUARD_KEY)) || 0; } catch { /* storage blocked */ }
    if (Date.now() - last > 10000) {
      try { sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now())); } catch { /* storage blocked */ }
      this.setState({ reloading: true });
      location.reload();
    }
  }
  render() {
    if (this.state.reloading) return <StatePage title="Loading the latest version…" message="This page was updated. Reloading now." />;
    if (this.state.error) return <StatePage title="Something went wrong" message="The workspace could not be displayed. Your saved work is not affected."><Button type="button" variant="primary" onClick={() => location.reload()}>Reload</Button></StatePage>;
    return this.props.children;
  }
}

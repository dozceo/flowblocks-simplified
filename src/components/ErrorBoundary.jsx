import React from 'react';

export default class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('FlowBlocks shell error', error, info); }
  render() {
    if (this.state.error) return <main className="shell-page"><h1>Something went wrong</h1><p>The workspace could not be displayed.</p><button onClick={() => location.reload()}>Reload</button></main>;
    return this.props.children;
  }
}

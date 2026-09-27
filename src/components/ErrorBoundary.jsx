import React from 'react';
import Button from './ui/Button.jsx';
import StatePage from './ui/StatePage.jsx';

export default class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('FlowBlocks shell error', error, info); }
  render() {
    if (this.state.error) return <StatePage title="Something went wrong" message="The workspace could not be displayed. Your saved work is not affected."><Button type="button" variant="primary" onClick={() => location.reload()}>Reload</Button></StatePage>;
    return this.props.children;
  }
}

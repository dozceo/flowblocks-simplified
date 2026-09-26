import React from 'react';
import { Link } from 'react-router-dom';

const content = {
  login: ['Sign in', 'Account sign-in will be enabled with Firebase Authentication after editor parity is verified.'],
  settings: ['Account settings', 'Account settings will be available when Firebase Authentication is connected. Editor preferences remain available inside the workspace.'],
  billing: ['Plan and usage', 'Billing and usage are not available yet.']
};
export default function ShellPage({ page }) {
  const [title, body] = content[page];
  return <main className="shell-page"><nav><Link to="/">FlowBlocks</Link><Link to="/app">Workspace</Link></nav><section><h1>{title}</h1><p>{body}</p><Link className="primary-link" to="/app">Open workspace</Link></section></main>;
}

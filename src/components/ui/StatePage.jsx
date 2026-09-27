import React from 'react';
import Panel from './Panel.jsx';

const ICONS = {
  warn: <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M12 8v5M12 16.5h.01M4.5 19h15a1 1 0 0 0 .87-1.5l-7.5-13a1 1 0 0 0-1.74 0l-7.5 13A1 1 0 0 0 4.5 19Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>,
  info: <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.7" /><path d="M12 11v5M12 7.8h.01" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" /></svg>
};

/** Centered full-page state (not found, unavailable, unauthorized, crashed) — one layout for every dead end,
 * always with a way forward in `children`. */
export default function StatePage({ tone = 'warn', title, message, children }) {
  return (
    <main className="error-page">
      <Panel as="div" className="error-card">
        <div className={`status-icon ${tone}`} aria-hidden="true">{ICONS[tone]}</div>
        <h1>{title}</h1>
        {message && <p>{message}</p>}
        {children && <div className="shell-actions">{children}</div>}
      </Panel>
    </main>
  );
}

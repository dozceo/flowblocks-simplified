import React from 'react';

/** Top chrome bar shared by every authenticated shell screen. */
export default function Toolbar({ left, right, className = '' }) {
  return (
    <header className={['shell-toolbar', className].filter(Boolean).join(' ')}>
      <div className="shell-toolbar-side">{left}</div>
      <div className="shell-toolbar-side shell-toolbar-side--end">{right}</div>
    </header>
  );
}

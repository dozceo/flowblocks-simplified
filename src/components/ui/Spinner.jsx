import React from 'react';

const SPOKES = Array.from({ length: 8 }, (_, i) => i);

/** Apple-style activity indicator: eight spokes with graduated opacity, rotated in eight steps.
 * Inherits `color`, so it reads correctly on plain, primary, and destructive surfaces. */
export default function Spinner({ size = 16, label, className = '' }) {
  return (
    <svg
      className={['fb-spinner', className].filter(Boolean).join(' ')}
      width={size} height={size} viewBox="0 0 24 24"
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    >
      {SPOKES.map((i) => (
        <line key={i} x1="12" y1="3" x2="12" y2="7.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"
          opacity={1 - i * 0.1} transform={`rotate(${-i * 45} 12 12)`} />
      ))}
    </svg>
  );
}

/** Inline "working on it" row for panels and dialogs — spinner plus the existing status copy. */
export function LoadingRow({ children, center = false }) {
  return (
    <p className={['loading-row', center && 'loading-row--center'].filter(Boolean).join(' ')} role="status">
      <Spinner size={16} />
      <span>{children}</span>
    </p>
  );
}

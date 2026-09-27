import React from 'react';

/** The FlowBlocks mark — same glyph as landingpage.html's nav logo, recolored via tokens so it flips with theme. */
export default function Logo({ withWordmark = true, size = 22 }) {
  return (
    <span className="fb-logo">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <rect x="3" y="5" width="12" height="9" rx="3" style={{ fill: 'var(--accent)' }} />
        <rect x="17" y="18" width="12" height="9" rx="3" style={{ fill: 'var(--green)' }} />
        <path d="M15 9.5h4a3 3 0 0 1 3 3V18" fill="none" style={{ stroke: 'var(--label-3)' }} strokeWidth="2" />
      </svg>
      {withWordmark && <span className="fb-wordmark">FlowBlocks</span>}
    </span>
  );
}

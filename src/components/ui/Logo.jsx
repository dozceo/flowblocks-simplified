import React from 'react';

/** The FlowBlocks mark — same glyph as landingpage.html's nav logo, recolored via tokens so it flips with theme.
 * `animated` plays the launch loop (styles/motion.css): the connector draws and the green block arrives. */
export default function Logo({ withWordmark = true, size = 22, animated = false, style }) {
  return (
    <span className={['fb-logo', animated && 'fb-mark-anim'].filter(Boolean).join(' ')} style={style}>
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <rect className="mk-from" x="3" y="5" width="12" height="9" rx="3" style={{ fill: 'var(--accent)' }} />
        <rect className="mk-to" x="17" y="18" width="12" height="9" rx="3" style={{ fill: 'var(--green)' }} />
        <path className="mk-link" pathLength="1" d="M15 9.5h4a3 3 0 0 1 3 3V18" fill="none" style={{ stroke: 'var(--label-3)' }} strokeWidth="2" />
      </svg>
      {withWordmark && <span className="fb-wordmark">FlowBlocks</span>}
    </span>
  );
}

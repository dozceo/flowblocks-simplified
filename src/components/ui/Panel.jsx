import React from 'react';

/** Elevated content card — the one card surface shared across the shell. */
export default function Panel({ as: As = 'section', className = '', ...props }) {
  return <As className={['panel', className].filter(Boolean).join(' ')} {...props} />;
}

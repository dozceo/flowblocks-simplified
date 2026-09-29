import React from 'react';
import { ICONS } from './icons.js';

export default function Icon({ name, className = '', size }) {
  const d = ICONS[name];
  if (!d) return null;
  return (
    <svg className={`i ${className}`} viewBox="0 0 20 20" width={size} height={size} aria-hidden="true" focusable="false">
      <path d={d} />
    </svg>
  );
}

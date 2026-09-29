import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import Button from './ui/Button.jsx';
import { useFocusTrap } from './ui/useFocusTrap.js';

/**
 * Contextual upgrade prompt shown when a workspace action hits a plan limit. Names the attempted
 * action and the benefit of upgrading, never interrupts typing/dragging/autosave/a running AI
 * request (callers only open this from an already-blocked, discrete action), and always returns
 * keyboard focus to the control that triggered it on close.
 */
export default function UpgradeSheet({ open, action, benefit, ctaLabel = 'View plans', returnFocusRef, onClose }) {
  const navigate = useNavigate();
  const sheetRef = useRef(null);
  useFocusTrap(sheetRef, open, { restoreFocus: !returnFocusRef });

  useEffect(() => {
    if (!open) return;
    sheetRef.current?.querySelector('button')?.focus();
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function close() {
    onClose?.();
    returnFocusRef?.current?.focus?.();
  }

  if (!open) return null;
  return (
    <div className="upgrade-sheet-backdrop" role="presentation" onClick={close}>
      <div className="upgrade-sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-labelledby="upgrade-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="upgrade-title">{action}</h2>
        <p>{benefit}</p>
        <div className="upgrade-sheet__actions">
          <Button type="button" variant="plain" onClick={close}>Not now</Button>
          <Button type="button" variant="primary" onClick={() => { close(); navigate('/plans'); }}>{ctaLabel}</Button>
        </div>
      </div>
    </div>
  );
}

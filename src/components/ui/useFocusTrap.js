import { useEffect } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keeps Tab / Shift+Tab inside a modal (role="dialog" aria-modal="true") while it is open, so
 * keyboard focus can't wander into — and act on — the page behind it. Optionally returns focus to
 * whatever was focused before the modal opened.
 */
export function useFocusTrap(ref, active = true, { restoreFocus = true } = {}) {
  useEffect(() => {
    if (!active) return undefined;
    const previous = document.activeElement;
    const focusables = () => {
      const root = ref.current;
      return root ? [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0) : [];
    };
    const onKey = (e) => {
      if (e.key !== 'Tab' || !ref.current) return;
      const items = focusables();
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      const inside = ref.current.contains(document.activeElement);
      if (!inside) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (restoreFocus && previous && typeof previous.focus === 'function' && document.contains(previous)) previous.focus();
    };
  }, [ref, active, restoreFocus]);
}

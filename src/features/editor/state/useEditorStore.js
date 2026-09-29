/* React binding for the framework-free editor store. One subscription per component via
 * useSyncExternalStore, with an optional selector so a component only re-renders when the slice
 * it reads actually changes (shallow-compared). */
import { useCallback, useRef, useSyncExternalStore } from 'react';

const identity = (s) => s;

export function useEditorStore(store, selector = identity, isEqual = shallowEqual) {
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const lastRef = useRef();
  const hasLast = useRef(false);

  const getSnapshot = useCallback(() => {
    const next = selectorRef.current(store.getState());
    if (hasLast.current && isEqual(lastRef.current, next)) return lastRef.current;
    lastRef.current = next; hasLast.current = true;
    return next;
  }, [store, isEqual]);

  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

function shallowEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!Object.is(a[k], b[k])) return false;
  return true;
}

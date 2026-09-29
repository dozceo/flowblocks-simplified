import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';

/** Legacy Menu: a popover anchored to a control. Items: {label, fn, kbd?, icon?, disabled?} |
 * {sep:true} | {section}. Arrow keys move focus, Escape closes and returns focus to the anchor,
 * a pointerdown outside closes it. */
export default function Menu({ menu, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const r = menu.anchor.getBoundingClientRect();
    const mw = ref.current.offsetWidth, mh = ref.current.offsetHeight;
    setPos({ left: Math.max(8, Math.min(r.left, innerWidth - mw - 8)), top: r.bottom + mh + 8 > innerHeight ? r.top - mh - 6 : r.bottom + 6 });
    const first = ref.current.querySelector('button');
    if (first) first.focus();
  }, [menu]);

  useEffect(() => {
    if (!menu) return undefined;
    const outside = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const t = setTimeout(() => document.addEventListener('pointerdown', outside), 0);
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', outside); };
  }, [menu, onClose]);

  if (!menu) return null;
  function onKeyDown(e) {
    const bs = [...ref.current.querySelectorAll('button:not(:disabled)')];
    const i = bs.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); bs[(i + 1) % bs.length]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length]?.focus(); }
    if (e.key === 'Escape') { e.preventDefault(); onClose(); menu.anchor.focus?.(); }
    e.stopPropagation();
  }
  return (
    <div className="menu" role="menu" ref={ref} style={pos || { left: -9999, top: -9999 }} onKeyDown={onKeyDown}>
      {menu.items.map((it, i) => {
        if (it.sep) return <hr key={i} />;
        if (it.section) return <div key={i} className="m-sec">{it.section}</div>;
        return (
          <button key={i} role="menuitem" disabled={it.disabled} onClick={() => { onClose(); it.fn(); }}>
            {it.icon ? <Icon name={it.icon} className="sm" /> : null}
            <span>{it.label}</span>
            {it.kbd ? <span className="kbd">{it.kbd}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

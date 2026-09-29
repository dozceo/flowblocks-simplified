/*
 * qa-probe.js — premium-cinematic-ui-ux visual QA probe.
 *
 * Paste into the browser console (or inject via Playwright/Puppeteer:
 * `await page.addScriptTag({ path })` then `await page.evaluate(() => window.__qa)`)
 * at each test width. Near read-only: it briefly moves focus to sample focus
 * styles (then restores it) and adds outlines only with qaProbe({ outline: true }).
 * Programmatic focus may not match :focus-visible in every browser, so treat
 * noFocusStyle as "verify by tabbing", not as proof of a defect.
 *
 * Reports:
 *   overflowX      elements wider than the viewport / page-level horizontal scroll
 *   clippedText    text cut by overflow:hidden/clip without an ellipsis
 *   smallTargets   interactive elements below the target size (default 24px; 44 for touch audit)
 *   unlabeled      buttons/links/inputs without an accessible name
 *   offscreenOverlays  dialogs/popovers/tooltips extending past the viewport
 *   noFocusStyle   focusable elements with no visible focus change (sampled)
 *   offScaleSpacing    margin/padding/gap values not on the spacing scale (sampled)
 */
(function () {
  function qaProbe(opts) {
    opts = Object.assign({ minTarget: 24, outline: false, scale: [0, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96, 128], limit: 40 }, opts || {});
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const out = { viewport: vw + 'x' + vh, pageOverflowX: document.documentElement.scrollWidth > vw, overflowX: [], clippedText: [], smallTargets: [], unlabeled: [], offscreenOverlays: [], noFocusStyle: [], offScaleSpacing: {} };
    const visible = (el, r) => r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    const describe = (el) => {
      let s = el.tagName.toLowerCase();
      if (el.id) s += '#' + el.id;
      else if (el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.');
      const t = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return t ? s + ' "' + t + '"' : s;
    };
    const mark = (el, color) => { if (opts.outline) el.style.outline = '2px solid ' + color; };
    const push = (arr, v) => { if (arr.length < opts.limit) arr.push(v); };

    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (!visible(el, r)) continue;
      const cs = getComputedStyle(el);

      // Horizontal overflow past the viewport (ignore fixed/scroll containers' own content)
      if (r.right > vw + 1 && cs.position !== 'fixed' && !el.closest('[data-qa-ignore]')) {
        let p = el.parentElement, scrolled = false;
        while (p && p !== document.body) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') { scrolled = true; break; } p = p.parentElement; }
        if (!scrolled) { push(out.overflowX, { el: describe(el), right: Math.round(r.right) }); mark(el, 'red'); }
      }

      // Clipped text: own text nodes, overflow hidden, content larger than box, no ellipsis
      const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (hasText && /hidden|clip/.test(cs.overflow + cs.overflowX + cs.overflowY)) {
        const cutX = el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis';
        const cutY = el.scrollHeight > el.clientHeight + 1;
        if (cutX || cutY) { push(out.clippedText, { el: describe(el), axis: cutX && cutY ? 'xy' : cutX ? 'x' : 'y', hasTitle: !!el.title }); mark(el, 'orange'); }
      }

      // Spacing scale (sampled)
      for (const prop of ['paddingTop', 'paddingLeft', 'marginTop', 'marginBottom', 'gap']) {
        const v = parseFloat(cs[prop]);
        if (v > 0 && !opts.scale.includes(Math.round(v))) out.offScaleSpacing[Math.round(v)] = (out.offScaleSpacing[Math.round(v)] || 0) + 1;
      }
    }

    const interactive = 'a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=menuitem],[tabindex]:not([tabindex="-1"])';
    for (const el of document.querySelectorAll(interactive)) {
      const r = el.getBoundingClientRect();
      if (!visible(el, r) || el.disabled) continue;
      if (Math.min(r.width, r.height) < opts.minTarget) { push(out.smallTargets, { el: describe(el), size: Math.round(r.width) + 'x' + Math.round(r.height) }); mark(el, 'magenta'); }
      const labelled = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') ||
        (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) || el.closest('label') ||
        (el.textContent || '').trim() || el.getAttribute('alt') || (el.tagName === 'INPUT' && /submit|button/.test(el.type) && el.value);
      if (!labelled) { push(out.unlabeled, describe(el)); mark(el, 'blue'); }
    }

    for (const el of document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog],[role=menu],[role=tooltip],[popover]')) {
      const r = el.getBoundingClientRect();
      if (!visible(el, r)) continue;
      if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) push(out.offscreenOverlays, { el: describe(el), rect: [r.left, r.top, r.right, r.bottom].map(Math.round) });
    }

    // Focus style sample: compare outline/box-shadow before and after focus
    const active = document.activeElement;
    [...document.querySelectorAll(interactive)].slice(0, 30).forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!visible(el, r)) return;
      const a = getComputedStyle(el); const before = a.outlineStyle + a.outlineWidth + a.boxShadow + a.borderColor + a.backgroundColor;
      el.focus({ preventScroll: true });
      const b = getComputedStyle(el); const after = b.outlineStyle + b.outlineWidth + b.boxShadow + b.borderColor + b.backgroundColor;
      if (before === after) push(out.noFocusStyle, describe(el));
    });
    if (active && active.focus) active.focus({ preventScroll: true });

    const summary = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Array.isArray(v) ? v.length : v]));
    console.group('%cqa-probe ' + out.viewport, 'font-weight:bold');
    console.table(summary);
    for (const k of ['overflowX', 'clippedText', 'smallTargets', 'unlabeled', 'offscreenOverlays', 'noFocusStyle']) if (out[k].length) { console.log(k); console.table(out[k]); }
    console.log('offScaleSpacing (px → count)', out.offScaleSpacing);
    console.groupEnd();
    window.__qa = out;
    return out;
  }
  window.qaProbe = qaProbe;
  qaProbe();
})();

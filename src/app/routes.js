/** Shared lazy loader for the editor route, so the dashboard can warm the chunk before a click. */
export const loadEditorPage = () => import('../pages/EditorPage.jsx');

export function preloadEditorPage() {
  const run = () => { loadEditorPage().catch(() => { /* offline: the route retries on navigation */ }); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 1500);
}

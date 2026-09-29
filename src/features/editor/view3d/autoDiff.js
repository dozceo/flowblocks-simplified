/**
 * Pure Compare / AI-proposal → Diff transition.
 * Returns whether depth mode changed so the engine can re-light and fly the camera
 * (setMode does that; the auto path must too).
 */
export function autoDiffTransition(mode, autoDiff, has, had) {
  if (has && !had && mode !== 'diff') return { mode: 'diff', autoDiff: mode, changed: true };
  if (!has && had && autoDiff) return { mode: autoDiff, autoDiff: null, changed: true };
  return { mode, autoDiff: autoDiff || null, changed: false };
}

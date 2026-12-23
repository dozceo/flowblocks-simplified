/** Which analytics event a dock run is. Build must not be recorded as Plan. */
export function aiRunEvent(mode) {
  if (mode === 'ask') return 'ai_ask';
  if (mode === 'build') return 'ai_build';
  return 'ai_plan';
}

/**
 * Sheet to show after editor mode changes.
 * A proposal sheet opened with a review note must survive the mode effect;
 * leaving proposal mode closes only that sheet.
 */
export function nextAISheet(mode, sheet) {
  if (mode === 'proposal') {
    if (sheet?.kind === 'proposal') return sheet;
    return { kind: 'proposal' };
  }
  if (sheet?.kind === 'proposal') return null;
  return sheet;
}

/* Cloud-conflict review helpers — pure (no Firebase, no DOM) so they're unit-testable. A conflict
 * means the cloud revision moved while this device had unsynced edits; the user picks a side and
 * the other side is kept as an automatic recovery snapshot, so nothing is silently discarded. */
import { FB } from '../core/graph/index.js';

const counts = (graph) => ({ blocks: graph?.nodes?.length || 0, connections: graph?.edges?.length || 0 });

/** Summary of how this device's graph differs from the cloud's. `identical` means only layout
 * (or nothing) differs structurally. */
export function describeConflict(cloudRecord, localRecord) {
  const cloud = cloudRecord?.graph, local = localRecord?.graph;
  if (!cloud || !local) return { cloud: counts(cloud), local: counts(local), summary: '', identical: false };
  const d = FB.diff(cloud, local);
  return {
    cloud: counts(cloud),
    local: counts(local),
    summary: FB.diffSummary(cloud, local, d),
    identical: d.isEmpty && !d.nodesMoved.length
  };
}

export function recoveryName(side, when = Date.now()) {
  const stamp = new Date(when).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  return side === 'cloud' ? `Cloud copy before “keep this device” · ${stamp}` : `This device’s copy before “load cloud” · ${stamp}`;
}

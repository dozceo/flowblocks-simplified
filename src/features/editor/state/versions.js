/* Saved versions — persistent named snapshots plus automatic recovery snapshots.
 * Separate from undo. Rules ported from the legacy Store (naming, 25-auto cap, head tracking). */
import { clone, uid } from '../../../core/graph/index.js';

export const MAX_AUTO_VERSIONS = 25;

/** Legacy Store.nextVersionName: V1.0, then bump the minor of the highest named Vx.y. */
export function nextVersionName(versions) {
  const named = versions.filter((v) => !v.auto).map((v) => /^V(\d+)\.(\d+)$/i.exec(v.name)).filter(Boolean);
  if (!named.length) return 'V1.0';
  const last = named.map((m) => [+m[1], +m[2]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).pop();
  return `V${last[0]}.${last[1] + 1}`;
}

export function latestVersionName(versions) {
  const named = versions.filter((v) => !v.auto);
  return named.length ? named[named.length - 1].name : 'Draft';
}

export const namedVersionCount = (versions) => versions.filter((v) => !v.auto).length;

/** Returns { versions, version, headVersionId } — the input array is not mutated. */
export function addVersion(versions, headVersionId, graph, { name, description, auto } = {}) {
  const version = {
    id: uid('v'), parentVersionId: headVersionId, branch: 'main', timestamp: Date.now(),
    name: name || nextVersionName(versions), description: description || '', auto: !!auto, snapshot: clone(graph)
  };
  let next = [...versions, version];
  const autos = next.filter((x) => x.auto);
  if (autos.length > MAX_AUTO_VERSIONS) {
    const drop = new Set(autos.slice(0, autos.length - MAX_AUTO_VERSIONS).map((x) => x.id));
    next = next.filter((x) => !drop.has(x.id));
  }
  return { versions: next, version, headVersionId: auto ? headVersionId : version.id };
}

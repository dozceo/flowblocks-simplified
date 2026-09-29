/* Edge geometry dispatcher — the legacy Canvas.edgeGeom/_edgeGeomUncached style resolution on top of
 * the verbatim router in edgeRouting.js. Per-edge arrowStyle wins over the board's; 'straight' uses
 * port distribution + orthogonal routing (with layout waypoints when a layout produced them). */
import { createEdgeRouter } from './edgeRouting.js';

export function makeEdgeGeom({ pos, spatial, vmEdges, direction = 'LR', boardStyle = 'curved', routes = null }) {
  const router = createEdgeRouter(pos, spatial);
  let ports = null;
  return function edgeGeom(a, b, lane = 0, edge = null, de = null) {
    const style = edge && edge.arrowStyle && edge.arrowStyle !== 'auto' ? edge.arrowStyle : boardStyle;
    const waypoints = (edge && routes && (routes.get(edge.id) || (de && routes.get(de.edgeId)))) || null;
    if (style === 'straight') {
      if (!ports) ports = router.computeEdgePorts(vmEdges || [], direction);
      const pick = (map) => {
        if (!map) return 0;
        if (edge && map.has(edge.id)) return map.get(edge.id);
        if (de && map.has(de.edgeId)) return map.get(de.edgeId);
        if (de && map.has(de.id)) return map.get(de.id);
        return 0;
      };
      return router.edgeGeomStraight(a, b, lane, edge, direction, waypoints, pick(ports.sourcePortOffsets), pick(ports.targetPortOffsets));
    }
    return router.edgeGeomCurved(a, b, lane, edge, direction, waypoints);
  };
}

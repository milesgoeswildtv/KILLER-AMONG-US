const WALL_WIDTH = 0.14;
const xy = tile => tile.split(',').map(Number);

export function physicalEdge([x, y], [tx, ty], extra = {}) {
  const vertical = x !== tx;
  return {
    x: vertical ? Math.min(x, tx) - WALL_WIDTH / 2 : x - 1,
    y: vertical ? y - 1 : Math.min(y, ty) - WALL_WIDTH / 2,
    w: vertical ? WALL_WIDTH : 1, h: vertical ? 1 : WALL_WIDTH,
    nx: tx - x, ny: ty - y, ...extra,
  };
}

export function boundaryEdges(map) {
  if (!map.walkable) return [];
  const available = new Set(map.walkable);
  const segments = new Map();
  for (const key of available) {
    const [x, y] = xy(key);
    for (const [dx, dy] of [[1,0], [-1,0], [0,1], [0,-1]]) {
      if (available.has(`${x + dx},${y + dy}`)) continue;
      const edge = physicalEdge([x, y], [x + dx, y + dy]);
      const id = dx ? `x:${edge.x}:${dx}` : `y:${edge.y}:${dy}`;
      if (!segments.has(id)) segments.set(id, []);
      segments.get(id).push(edge);
    }
  }
  return [...segments.values()].flatMap(edges => {
    const runs = [];
    const axis = edges[0].nx ? 'y' : 'x';
    const length = axis === 'x' ? 'w' : 'h';
    edges.sort((a,b) => a[axis] - b[axis]);
    for (const edge of edges) {
      const last = runs.at(-1);
      if (last && last[axis] + last[length] === edge[axis]) last[length]++;
      else runs.push(edge);
    }
    return runs;
  });
}

export function edgeOpen(edge, routing, states) {
  return (!edge.room || states?.[edge.room] !== false) &&
    (edge.side === 'both' || edge.side === routing || routing === 'all');
}

export function visibleGateEdges(gates) {
  return (gates ?? []).flatMap(gate => gate.edges.map(([from, to]) =>
    physicalEdge(xy(from), xy(to), { gate: gate.id, state: gate.state, since: gate.since, until: gate.until })));
}

export function gateHeight(edge, time) {
  if (edge.state === 'open') return 0;
  if (!['opening', 'closing'].includes(edge.state) || !edge.since || !edge.until) return .8;
  const t = Math.max(0, Math.min(1, (time - edge.since) / (edge.until - edge.since)));
  const smooth = t * t * (3 - 2 * t);
  return .8 * (edge.state === 'opening' ? 1 - smooth : smooth);
}

import { DOMAINS, FOG_RADIUS, ROOMS } from './config.js';

export const cell = (x, y) => `${x},${y}`;
const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const passages = { vault: 'back', back: 'vault', high: 'workshop', workshop: 'high' };
const edge = (a, b) => a < b ? `${a}/${b}` : `${b}/${a}`;

export function makeBoard(map) {
  const { width, height } = map;
  if (![width, height].every(size => Number.isInteger(size) && size > 2)) {
    throw new Error('Invalid Headquarters dimensions');
  }
  const rooms = new Map();
  const anchors = {};
  for (const [id, [x, y, w, h]] of Object.entries(map.rooms)) {
    anchors[id] = cell(x + Math.floor(w / 2), y + Math.floor(h / 2));
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) {
        const key = cell(col, row);
        if (rooms.has(key) || col <= 1 || row <= 1 || col >= width || row >= height) {
          throw new Error('Invalid room footprint');
        }
        rooms.set(key, id);
      }
    }
  }
  const tiles = new Map();
  const walkable = map.walkable && new Set(map.walkable);
  for (let y = 2; y < height; y++) {
    for (let x = 2; x < width; x++) {
      const key = cell(x, y);
      if (!walkable || walkable.has(key)) tiles.set(key, { x, y, room: rooms.get(key) ?? null });
    }
  }
  if (walkable && (walkable.size !== tiles.size || [...rooms.keys()].some(key => !tiles.has(key)))) {
    throw new Error('Invalid walkable tile mask');
  }
  const doorEdges = new Map();
  for (const id of Object.keys(ROOMS)) {
    const doors = map.doors[id];
    const expected = id === 'casino' ? 4 : ['vault', 'high', 'workshop', 'back'].includes(id) ? 2 : 3;
    if (!anchors[id] || !doors || Object.values(doors).flat().length !== expected) {
      throw new Error('Invalid door clearance map');
    }
    for (const [side, entries] of Object.entries(doors)) {
      for (const [x, y, outsideX, outsideY] of entries) {
        const from = cell(x, y);
        const to = cell(outsideX, outsideY);
        const key = edge(from, to);
        if (rooms.get(from) !== id || !tiles.has(to) || rooms.has(to) ||
            Math.abs(x - outsideX) + Math.abs(y - outsideY) !== 1 || doorEdges.has(key) ||
            !(id === 'casino' ? side === 'both' : ['A', 'B'].includes(side))) {
          throw new Error('Invalid door geometry');
        }
        doorEdges.set(key, side);
      }
    }
  }
  if (!map.starts.every(([x, y]) => tiles.has(cell(x, y))) || map.starts.length < 8 ||
      new Set(map.starts.map(([x, y]) => cell(x, y))).size !== map.starts.length) {
    throw new Error('Invalid starting cells');
  }
  const walls = new Set((map.walls ?? []).map(([x, y, tx, ty]) => {
    const a = cell(x, y);
    const b = cell(tx, ty);
    const key = edge(a, b);
    if (!tiles.has(a) || !tiles.has(b) || Math.abs(x - tx) + Math.abs(y - ty) !== 1 || doorEdges.has(key)) {
      throw new Error('Invalid wall geometry');
    }
    return key;
  }));
  const spotlight = {};
  if (map.spotlights) {
    for (const wing of ['WEST', 'EAST']) {
      const corridors = map.spotlights[wing];
      if (corridors?.length !== 2 || corridors.some(c => !c.length)) throw new Error('Invalid spotlight corridors');
      spotlight[wing] = new Set(corridors.flat().map(([x, y]) => cell(x, y)));
      if ([...spotlight[wing]].some(t => !tiles.has(t) || rooms.has(t))) throw new Error('Invalid spotlight tile');
    }
  }

  function neighbors(position, side, passageOpen) {
    const tile = tiles.get(position);
    if (!tile) return [];
    const result = [];
    for (const [dx, dy] of directions) {
      const next = cell(tile.x + dx, tile.y + dy);
      if (!tiles.has(next) || walls.has(edge(position, next))) continue;
      const door = doorEdges.get(edge(position, next));
      if (rooms.get(position) === rooms.get(next) || door === 'both' || door === side || (door && side === 'all')) result.push(next);
    }
    if (passageOpen && passages[tile.room]) result.push(anchors[passages[tile.room]]);
    return result;
  }

  function routes(start, max, side, passageOpen, occupied = new Set()) {
    const frontier = [{ position: start, path: [] }];
    const visited = new Set([start]);
    const result = {};
    const startRoom = rooms.get(start);
    for (const { position, path } of frontier) {
      if (path.length >= max) continue;
      for (const next of neighbors(position, side, passageOpen)) {
        if (visited.has(next)) continue;
        const nextPath = [...path, next];
        const nextRoom = rooms.get(next);
        if (!Object.hasOwn(result, next) && (!occupied.has(next) || nextRoom)) result[next] = nextPath;
        if (!nextRoom || (nextRoom === startRoom && rooms.get(position) === startRoom)) {
          visited.add(next);
          frontier.push({ position: next, path: nextPath });
        }
      }
    }
    return result;
  }

  const reverseGraphs = new Map();

  function distancesToRooms(targets, side, passageOpen) {
    const key = side + ':' + passageOpen;
    let reverse = reverseGraphs.get(key);
    if (!reverse) {
      reverse = new Map([...tiles.keys()].map(position => [position, []]));
      for (const position of tiles.keys()) {
        for (const next of neighbors(position, side, passageOpen)) reverse.get(next).push(position);
      }
      reverseGraphs.set(key, reverse);
    }
    const queue = [...rooms].filter(([, room]) => targets.includes(room)).map(([position]) => position);
    const distances = new Map(queue.map(position => [position, 0]));
    for (const position of queue) {
      for (const previous of reverse.get(position)) {
        if (distances.has(previous)) continue;
        distances.set(previous, distances.get(position) + 1);
        queue.push(previous);
      }
    }
    return distances;
  }

  function awareness(viewer, side, passageOpen, litWing, radius = FOG_RADIUS) {
    const originRoom = rooms.get(viewer);
    const seen = new Set([viewer]);
    const queue = [[viewer, 0]];
    for (const [position, distance] of queue) {
      if (distance === radius) continue;
      const currentRoom = rooms.get(position);
      for (const next of neighbors(position, side, passageOpen)) {
        if (seen.has(next)) continue;
        const nextRoom = rooms.get(next);
        // A room can be the starting point or a sightline endpoint. A path
        // cannot use a room as a window onto another space beyond it.
        if (originRoom && nextRoom && nextRoom !== originRoom) continue;
        if (!originRoom && currentRoom && nextRoom !== currentRoom) continue;
        seen.add(next);
        queue.push([next, distance + 1]);
      }
    }
    if (originRoom) for (const [position, room] of rooms) {
      if (room === originRoom) seen.add(position);
    }
    for (const position of spotlight[litWing] ?? []) seen.add(position);
    return seen;
  }

  return {
    routes, awareness, neighbors, spotlight, distancesToRooms,
    anchor: room => anchors[room],
    roomAt: position => rooms.get(position) ?? null,
    canSearch: position => DOMAINS.includes(rooms.get(position)),
    publicMap: { width, height, rooms: map.rooms, doors: map.doors, walls: map.walls ?? [], rotations: map.rotations ?? {},
      ...(map.layout && { layout: map.layout }), ...(walkable && { walkable: [...walkable] }) },
  };
}

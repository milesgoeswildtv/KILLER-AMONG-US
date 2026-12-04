import { EXPANDED_MAP } from '../../maps.js';
import { cell, makeBoard } from '../../board.js';
import { shuffle } from '../../random.js';

const translate = (x, y, dx, dy) => [x + dx, y + dy];
export const xy = tile => tile.split(',').map(Number);
const rect = (x, y, width, height) => Array.from({ length: height }, (_, row) =>
  Array.from({ length: width }, (_, col) => cell(x + col, y + row))).flat();

const width = 49;
const height = 45;
const names = Object.keys(EXPANDED_MAP.rooms);
const offset = room => {
  const index = names.indexOf(room);
  return [5 + (index % 3) * 2, 4 + Math.floor(index / 3) * 2];
};
const rooms = Object.fromEntries(names.map(room => {
  const [x, y, w, h] = EXPANDED_MAP.rooms[room];
  return [room, [...translate(x, y, ...offset(room)), w, h]];
}));
const doors = Object.fromEntries(names.map(room => [room,
  Object.fromEntries(Object.entries(EXPANDED_MAP.doors[room]).map(([side, apertures]) => [
    side, apertures.map(([x, y, tx, ty]) => [...translate(x, y, ...offset(room)), ...translate(tx, ty, ...offset(room))]),
  ]))]));
const interior = new Set(Object.values(rooms).flatMap(bounds => rect(...bounds)));

// Parallel galleries and a service perimeter create intersections without
// scaling the approved models. Each aperture retains an unobstructed approach.
const circulation = new Set([
  ...rect(3, 3, 44, 3), ...rect(3, 40, 44, 3), ...rect(3, 3, 3, 40), ...rect(44, 3, 3, 40),
  ...rect(6, 12, 38, 3), ...rect(6, 31, 38, 3),
  ...rect(16, 6, 3, 34), ...rect(33, 6, 3, 34),
  ...rect(6, 22, 38, 3), ...rect(24, 6, 3, 34),
].filter(tile => !interior.has(tile)));
for (const sides of Object.values(doors)) for (const apertures of Object.values(sides)) {
  for (const [x, y, ex, ey] of apertures) {
    let tx = ex, ty = ey;
    while (tx > 1 && ty > 1 && tx < width && ty < height && !interior.has(cell(tx, ty)) &&
      !circulation.has(cell(tx, ty))) {
      circulation.add(cell(tx, ty));
      tx += ex - x;
      ty += ey - y;
    }
  }
}
const upstairs = new Set([...circulation, ...interior]);
const starts = [
  [5, 12], [13, 12], [24, 13], [35, 13], [44, 12], [16, 20],
  [34, 20], [5, 31], [13, 32], [24, 33], [37, 32], [44, 32],
];
export const CONCURRENT_MAP = {
  id: 'hq-lockdown-49x45', layout: 'lockdown-hq', width, height, rooms, doors, walls: [],
  walkable: [...upstairs], starts,
};

const underbellyTiles = new Set([
  ...rect(4, 4, 20, 2), ...rect(4, 10, 20, 2), ...rect(4, 16, 20, 2),
  ...rect(4, 4, 2, 14), ...rect(12, 4, 2, 14), ...rect(22, 4, 2, 14),
]);
export const UNDERBELLY = {
  layout: 'underbelly', width: 27, height: 21, rooms: {}, doors: {}, walls: [], walkable: [...underbellyTiles],
};

export const ENTRANCES = [
  { id: 'northwest', upper: '9,9', lower: '4,4' }, { id: 'northeast', upper: '41,9', lower: '23,4' },
  { id: 'southwest', upper: '9,38', lower: '4,17' }, { id: 'southeast', upper: '41,39', lower: '23,17' },
  { id: 'west-service', upper: '5,23', lower: '4,10' }, { id: 'east-service', upper: '44,23', lower: '23,10' },
];
export const EGRESS = { id: 'egress', upper: '25,31', lower: '12,10' };

export const GATES = [
  { id: 'north-rail', edges: [['8,4', '9,4'], ['8,5', '9,5']] },
  { id: 'east-rail', edges: [['22,7', '22,8'], ['23,7', '23,8']] },
  { id: 'south-rail', edges: [['17,16', '18,16'], ['17,17', '18,17']] },
  { id: 'west-rail', edges: [['4,13', '4,14'], ['5,13', '5,14']] },
].map(gate => ({ ...gate, switches: [...new Set(gate.edges.flat())] }));

const stations = ['vault', 'high', 'workshop', 'back'];
const upper = makeBoard(CONCURRENT_MAP);
const relative = (room, tx, ty) => {
  const [x, y] = rooms[room];
  return cell(x + tx, y + ty);
};
export const OBJECTIVES = {
  generators: Object.fromEntries(stations.map(room => [room, upper.anchor(room)])),
  terminal: relative('office', 2, 1),
  exits: { A: upper.anchor('casino'), B: relative('office', 4, 3) },
  intelligence: {
    after: [[0,0], [1,0], [3,0], [5,0], [0,1], [5,1], [0,3], [5,3], [1,4], [4,4]].map(([x,y]) => relative('after',x,y)),
    kitchen: [[0,0], [1,0], [3,0], [4,0], [0,1], [4,1], [0,3], [4,3], [1,4], [3,4]].map(([x,y]) => relative('kitchen',x,y)),
  },
};

export const LOCKDOWN_ROOMS = ['control', 'after', 'kitchen', 'office'];
const gateForEdge = (a, b) => GATES.find(gate => gate.edges.some(([from, to]) =>
  (from === a && to === b) || (from === b && to === a)));
const directions = [[0,-1], [1,0], [0,1], [-1,0]];
export const isGateClosed = gate => gate?.state === 'closed' || gate?.state === 'opening' || gate?.state === 'manual override';

export const concurrentBoard = {
  upper,
  roomAt: (floor, tile) => floor === 'L0' ? upper.roomAt(tile) : null,
  has: (floor, tile) => (floor === 'L0' ? upstairs : underbellyTiles).has(tile),
  neighbors(state, floor, tile, roomOpen, { sight = false } = {}) {
    if (floor === 'L0') {
      const from = upper.roomAt(tile);
      return upper.neighbors(tile, 'all', false).filter(next => {
        const to = upper.roomAt(next);
        if (from === to) return true;
        return (!sight || !from || roomOpen(from)) && (!to || roomOpen(to));
      });
    }
    if (!underbellyTiles.has(tile)) return [];
    const [x, y] = xy(tile);
    return directions.map(([dx, dy]) => cell(x + dx, y + dy)).filter(next => underbellyTiles.has(next) &&
      !isGateClosed(state.gates[gateForEdge(tile, next)?.id]));
  },
  mapFor: floor => floor === 'L0' ? upper.publicMap : UNDERBELLY,
};

export function paths(start, max, neighbors) {
  const found = new Map([[start, []]]);
  for (const [tile, route] of found) {
    if (route.length >= max) continue;
    for (const to of neighbors(tile)) if (!found.has(to)) found.set(to, [...route, to]);
  }
  found.delete(start);
  return found;
}

export function pickSpawns(random, count, minDistance, board = concurrentBoard, pool = CONCURRENT_MAP.starts) {
  const candidates = shuffle(pool.map(([x,y]) => cell(x,y)), random);
  const separated = new Map(candidates.map(tile => [tile, paths(tile, minDistance - 1,
    next => board.neighbors({ gates: {} }, 'L0', next, room => !LOCKDOWN_ROOMS.includes(room)))]));
  function select(remaining, selected) {
    if (selected.length === count) return selected;
    for (let i = 0; i <= remaining.length - (count - selected.length); i++) {
      const tile = remaining[i];
      const found = select(remaining.slice(i + 1).filter(candidate => !separated.get(tile).has(candidate)), [...selected, tile]);
      if (found) return found;
    }
    return null;
  }
  const chosen = select(candidates, []);
  if (!chosen) throw new Error('Spawn pool cannot satisfy configured separation');
  return chosen;
}

export const LEGACY_MAP = {
  id: 'hq-29x27',
  width: 29, height: 27,
  rooms: {
    vault: [2, 2, 6, 5], control: [13, 2, 6, 5], high: [24, 2, 5, 5],
    after: [2, 12, 6, 5], casino: [13, 12, 6, 5], kitchen: [24, 12, 5, 5],
    workshop: [2, 22, 6, 5], office: [13, 22, 6, 5], back: [24, 22, 5, 5],
  },
  doors: {
    vault: { A: [[7, 4, 8, 4]], B: [[5, 6, 5, 7]] },
    control: { A: [[16, 6, 16, 7]], B: [[13, 4, 12, 4], [18, 4, 19, 4]] },
    high: { A: [[26, 6, 26, 7]], B: [[24, 4, 23, 4]] },
    after: { A: [[7, 14, 8, 14]], B: [[5, 12, 5, 11], [5, 16, 5, 17]] },
    casino: { both: [[16, 12, 16, 11], [18, 14, 19, 14], [16, 16, 16, 17], [13, 14, 12, 14]] },
    kitchen: { A: [[24, 14, 23, 14]], B: [[26, 12, 26, 11], [26, 16, 26, 17]] },
    workshop: { A: [[5, 22, 5, 21]], B: [[7, 24, 8, 24]] },
    office: { A: [[16, 22, 16, 21]], B: [[13, 24, 12, 24], [18, 24, 19, 24]] },
    back: { A: [[24, 24, 23, 24]], B: [[26, 22, 26, 21]] },
  },
  starts: [[16, 11], [12, 14], [19, 14], [16, 17], [15, 11], [12, 15], [19, 15], [15, 17]],
  walls: [],
};

// Retain the nine room footprints and spread each row and column apart. Door
// thresholds translate with their rooms so the openings and collision agree.
const offsetsX = { vault: 0, after: 0, workshop: 0, control: 3, casino: 3, office: 3, high: 6, kitchen: 6, back: 6 };
const offsetsY = { vault: 0, control: 0, high: 0, after: 3, casino: 3, kitchen: 3, workshop: 6, office: 6, back: 6 };
const rooms = Object.fromEntries(Object.entries(LEGACY_MAP.rooms).map(([room, [x, y, w, h]]) =>
  [room, [x + offsetsX[room], y + offsetsY[room], w, h]]));
const doors = Object.fromEntries(Object.entries(LEGACY_MAP.doors).map(([room, sides]) =>
  [room, Object.fromEntries(Object.entries(sides).map(([side, entrances]) =>
    [side, entrances.map(([x, y, tx, ty]) =>
      [x + offsetsX[room], y + offsetsY[room], tx + offsetsX[room], ty + offsetsY[room]])]))]));

function choke(x, firstRow) {
  return Array.from({ length: 4 }, (_, offset) => [x, firstRow + offset]);
}

const spotlights = {
  WEST: [choke(5, 9), choke(5, 22)],
  EAST: [choke(32, 9), choke(32, 22)],
};

export const EXPANDED_MAP = {
  id: 'hq-35x33',
  width: 35,
  height: 33,
  rooms,
  doors,
  starts: LEGACY_MAP.starts.map(([x, y]) => [x + offsetsX.casino, y + offsetsY.casino]),
  spotlights,
  // Leave both ends of each chute open to the surrounding floor on either
  // door setting. Players can route around the partitions when approaching.
  walls: Object.values(spotlights).flat(2).flatMap(([x, y]) =>
    [[x - 1, y, x, y], [x, y, x + 1, y]]),
};

export function mapForMatch(state, latest) {
  if (!state.matchId || state.boardId === latest.id) return latest;
  if (!state.boardId || state.boardId === LEGACY_MAP.id) return LEGACY_MAP;
  if (state.boardId === EXPANDED_MAP.id) return EXPANDED_MAP;
  throw new Error('Unknown board for active match');
}

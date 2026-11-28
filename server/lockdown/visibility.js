import { canAct, downed } from './health.js';

export const coords = key => key.split(',').map(Number);
export const bearings = { N: [0,-1], E: [1,0], S: [0,1], W: [-1,0] };

export function visionFor(player, config) {
  if (!canAct(player)) return { kind: 'none', reach: 0 };
  if (downed(player)) return { kind: 'downed', reach: config.downedAura };
  if (player.flashlight) return { kind: 'beam', reach: config.flashlight.length,
    cone: config.flashlight.cone, heading: bearings[player.facing] };
  return { kind: 'lantern', reach: config.lanternReach };
}

export function adjacent(state, board, a, b) {
  return board.neighbors(a, state.routing, false).includes(b);
}

export function openRay(state, board, [x, y], [tx, ty]) {
  const dx = Math.abs(tx - x), dy = Math.abs(ty - y);
  const sx = Math.sign(tx - x), sy = Math.sign(ty - y);
  let intoX = dx ? 0.5 / dx : Infinity;
  let intoY = dy ? 0.5 / dy : Infinity;
  while (x !== tx || y !== ty) {
    const current = `${x},${y}`;
    if (Math.abs(intoX - intoY) < 1e-9) {
      const a = `${x + sx},${y}`, b = `${x},${y + sy}`, diagonal = `${x + sx},${y + sy}`;
      if (!adjacent(state, board, current, a) || !adjacent(state, board, current, b) ||
        !adjacent(state, board, a, diagonal) || !adjacent(state, board, b, diagonal)) return false;
      x += sx; y += sy; intoX += 1 / dx; intoY += 1 / dy;
    } else if (intoX < intoY) {
      x += sx; intoX += 1 / dx;
      if (!adjacent(state, board, current, `${x},${y}`)) return false;
    } else {
      y += sy; intoY += 1 / dy;
      if (!adjacent(state, board, current, `${x},${y}`)) return false;
    }
  }
  return true;
}

export function canSee(state, viewer, tile, board, config, maximum = Infinity) {
  if (!canAct(viewer)) return false;
  const a = coords(viewer.position), b = coords(tile);
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const distance = Math.hypot(dx, dy);
  const vision = visionFor(viewer, config);
  const reach = vision.kind === 'beam' ? vision.reach : config.playingSight;
  if (distance > Math.min(reach, maximum)) return false;
  if (vision.kind === 'beam' && distance &&
    (dx * vision.heading[0] + dy * vision.heading[1]) / distance < vision.cone) return false;
  // Environmental illumination changes the scene, never this authorization.
  return openRay(state, board, a, b);
}

export function distressArea(state, origin, board, radius) {
  const visited = new Set([origin]);
  const queue = [[origin, 0]];
  for (const [tile, depth] of queue) {
    if (depth === radius) continue;
    for (const next of board.neighbors(tile, state.routing, false)) {
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push([next, depth + 1]);
    }
  }
  return visited;
}

export function bearing(from, to) {
  const [x,y] = coords(from);
  const [a,b] = coords(to);
  if (x === a && y === b) return 'nearby';
  const rose = ['east','southeast','south','southwest','west','northwest','north','northeast'];
  return rose[(Math.round(Math.atan2(b-y, a-x) * 4 / Math.PI) + 8) % 8];
}

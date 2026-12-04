import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CONCURRENT_MAP, UNDERBELLY, EGRESS, ENTRANCES, GATES, OBJECTIVES, concurrentBoard, paths } from '../server/lockdown/concurrent/geometry.js';
import { lootSites } from '../server/lockdown/concurrent/items.js';
import { roomNames } from '../public/ui.js';

const output = process.argv[2] ?? 'artifacts/concurrent/navigation';
await mkdir(output, { recursive: true });
const cell = 18;
const number = (value, axis) => (Number(value) - .5) * cell + (axis ? 54 : 34);
const center = tile => tile.split(',').map(number);
const rect = ([x,y,w,h], fill, stroke = 'none') => `<rect x="${number(x,0) - cell/2}" y="${number(y,1) - cell/2}" width="${w*cell}" height="${h*cell}" fill="${fill}" stroke="${stroke}"/>`;
const dot = (tile, label, fill, offset = 0) => {
  const [x,y] = center(tile);
  return `<g><title>${label} at ${tile}</title><circle cx="${x}" cy="${y}" r="4.5" fill="${fill}"/>` +
    `<text x="${x+6}" y="${y-5+offset}" class="tag">${label}</text></g>`;
};
const line = (a, b, color, width) => {
  const [x1,y1] = center(a), [x2,y2] = center(b);
  return `<path d="M ${x1} ${y1} L ${x2} ${y2}" stroke="${color}" stroke-width="${width}"/>`;
};

function draw(map, title, detail, extras) {
  const width = map.width * cell + 68, height = map.height * cell + 116;
  const grid = [...Array(map.width)].map((_,i) =>
    `<text x="${number(i+1,0)}" y="48" class="axis">${i+1}</text>`).join('') +
    [...Array(map.height)].map((_,i) => `<text x="23" y="${number(i+1,1)+3}" class="axis">${i+1}</text>`).join('');
  const rooms = Object.entries(map.rooms).map(([id, bounds]) => {
    const [x,y,w] = bounds;
    return rect(bounds, ['control','after','kitchen','office'].includes(id) ? '#78533f' : '#3f524b', '#d9b272') +
      `<text x="${number(x+(w-1)/2,0)}" y="${number(y,1)+5}" class="room">${roomNames[id]}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <style>text{font-family:system-ui,sans-serif;fill:#f4e6cc}.axis{font-size:9px;text-anchor:middle;fill:#c9b897}.room{font-size:10px;text-anchor:middle;font-weight:700}.tag{font-size:9px;paint-order:stroke;stroke:#171513;stroke-width:2.3px}</style>
  <rect width="100%" height="100%" fill="#171513"/>
  <text x="29" y="27" font-size="16">${title}</text>
  ${rect([1,1,map.width,map.height], '#201b19', '#9b8262')}
  ${map.walkable.map(tile => rect([...tile.split(',').map(Number),1,1], '#283b3d', '#263235')).join('')}
  ${grid}${rooms}${extras}
  <text x="29" y="${height - 30}" font-size="11">${detail}</text>
  <text x="29" y="${height - 13}" font-size="10">North at top. Labels are 1-based gameplay tiles. Every grid square is 1 world unit.</text>
  </svg>\n`;
}
const links = [...ENTRANCES, EGRESS];
const upstairs = Object.values(CONCURRENT_MAP.doors).flatMap(doors => Object.values(doors).flat())
  .map(([x,y,tx,ty]) => line(`${x},${y}`, `${tx},${ty}`, '#e5c180', 2.1)).join('') +
  CONCURRENT_MAP.starts.map(([x,y], index) => dot(`${x},${y}`, 'S'+(index+1), '#b1d39e')).join('') +
  Object.entries(OBJECTIVES.generators).map(([room,tile]) => dot(tile, room.toUpperCase(), '#f5d08b')).join('') +
  Object.entries(OBJECTIVES.exits).map(([id,tile]) => dot(tile, 'Escape '+id, '#eaa2a8')).join('') +
  dot(OBJECTIVES.terminal, 'ID Terminal', '#eaa2a8') +
  links.map(point => dot(point.upper, point.id, '#71d5e4')).join('');
const below = links.map(point => dot(point.lower, point.id, '#71d5e4')).join('') + GATES.map(gate =>
  gate.edges.map(([a,b]) => line(a,b,'#ff9777',3)).join('') + dot(gate.switches[0], gate.id, '#ff9777')).join('');
await writeFile(join(output, 'hq-navigation.svg'), draw(CONCURRENT_MAP, 'FULL TILT HQ · L0 Navigation',
  'Blue: circulation. Amber rooms: circuit controlled. Green: spawn pool. Cyan: ladders. Diagnostic only.', upstairs));
await writeFile(join(output, 'underbelly-navigation.svg'), draw(UNDERBELLY, 'THE UNDERBELLY · B1 Navigation',
  'Cyan: ladders and emergency egress. Red: gates and adjacent switch tiles. Diagnostic only.', below));

const distance = (from, to, floor, roomOpen = () => true) => from === to ? 0 :
  paths(from, 150, tile => concurrentBoard.neighbors({ gates: {} }, floor, tile, roomOpen)).get(to)?.length ?? null;
const stations = Object.entries(OBJECTIVES.generators);
const openInitial = room => !['control','after','kitchen','office'].includes(room);
const data = {
  dimensions: { L0: [CONCURRENT_MAP.width, CONCURRENT_MAP.height], B1: [UNDERBELLY.width, UNDERBELLY.height] },
  walkable: { L0: CONCURRENT_MAP.walkable, B1: UNDERBELLY.walkable },
  rooms: CONCURRENT_MAP.rooms, doors: CONCURRENT_MAP.doors, stations: OBJECTIVES.generators,
  terminal: OBJECTIVES.terminal, extraction: OBJECTIVES.exits, intelligence: OBJECTIVES.intelligence,
  access: ENTRANCES, emergencyEgress: EGRESS, gates: GATES, lootSites,
  spawns: CONCURRENT_MAP.starts.map(point => ({ tile: point.join(','), nearestGeneratorMP:
    Math.min(...stations.map(([,tile]) => distance(point.join(','), tile, 'L0', openInitial))) })),
  shortestStationRoutes: Object.fromEntries(stations.map(([id,from]) => [id, Object.fromEntries(
    [...stations, ['escapeA', OBJECTIVES.exits.A]].map(([name,to]) => [name,distance(from,to,'L0')]))])),
  shortestAccessRoutes: ENTRANCES.flatMap((source, i) => ENTRANCES.slice(i+1).map(target => ({
    from: source.id, to: target.id, upstairsMP: distance(source.upper,target.upper,'L0'),
    viaUnderbellyMP: distance(source.lower,target.lower,'B1') + 2,
  }))),
};
await writeFile(join(output, 'lockdown-navigation.json'), JSON.stringify(data, null, 2) + '\n');

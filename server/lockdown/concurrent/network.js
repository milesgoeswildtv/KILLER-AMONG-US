import { CIRCUITS } from './config.js';
import { downed, standing } from '../health.js';
import { xy } from './geometry.js';

export const gap = (a, b) => {
  const [x, y] = xy(a), [u, v] = xy(b);
  return Math.abs(x - u) + Math.abs(y - v);
};

export const online = generator => generator.progress === generator.required;
export const circuit = (state, room) => CIRCUITS[room]?.every(id => online(state.generators[id])) ?? true;
export const fullPower = state => Object.values(state.generators).every(online);
export const protectedStation = (state, station) => Object.entries(CIRCUITS)
  .some(([room, members]) => members.includes(station) && circuit(state, room));
export function roomOpen(state, room) {
  if (!circuit(state, room)) return false;
  if (!state.shutdown || !state.closedOnShutdown.includes(room)) return true;
  return room === 'office' && state.lockdown === 'survivor';
}
export const exitEligible = (state, id) => fullPower(state) && (id === 'A' || state.lockdown === 'survivor');
export const at = (player, floor, tile, radius = 1) => player.floor === floor && gap(player.position, tile) <= radius;
export const generatorArea = (player, room, board) => standing(player) &&
  board.roomAt(player.floor, player.position) === room;
export const extractionArea = (player, id, config, board) => standing(player) && player.role === 'Survivor' &&
  board.roomAt(player.floor, player.position) === (id === 'A' ? 'casino' : 'office') &&
  at(player, 'L0', config.exitTiles[id], 2);
export const roomCount = (state, room, board) => state.players.filter(player =>
  (standing(player) || downed(player)) && board.roomAt(player.floor, player.position) === room).length;
export function clearAbandoned(state, config, board) {
  for (const [room, generator] of Object.entries(state.generators)) {
    if (generator.progress && !online(generator) && !state.players.some(player => generatorArea(player, room, board))) {
      generator.progress = 0;
    }
  }
  for (const [id, exit] of Object.entries(state.exits)) {
    if (!exit.open && exit.progress && !state.players.some(player => extractionArea(player, id, config, board))) {
      exit.progress = 0;
    }
  }
}

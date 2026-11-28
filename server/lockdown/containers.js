import { requireRule } from '../lobby.js';
import { shuffle } from '../random.js';
import { ITEMS } from './config.js';
import { hasItem } from './inventory.js';

// Playtest markers on existing room and circulation tiles. Corridor markers
// are flush UI cues, so they neither add collision nor occupy door clearances.
const sites = {
  vault: [['3,3', 'Deposit drawer'], ['6,2', 'Bullion cabinet'], ['3,5', 'Lockbox']],
  control: [['17,2', 'Console drawer'], ['20,2', 'Equipment locker'], ['17,5', 'Cable trunk']],
  high: [['31,2', 'Bar cabinet'], ['33,3', 'Valet bag'], ['33,5', 'Display drawer']],
  after: [['3,15', 'Coat locker'], ['3,18', 'Lounge cabinet'], ['6,19', 'Bottles crate']],
  kitchen: [['31,15', 'Pantry cabinet'], ['34,16', 'Steel drawer'], ['34,19', 'Utility locker']],
  workshop: [['2,29', 'Toolbox'], ['3,31', 'Parts drawer'], ['6,32', 'Service trunk']],
  office: [['16,28', 'Records cabinet'], ['21,28', 'Lateral file'], ['17,32', 'Desk drawer']],
  back: [['30,28', 'Military trunk'], ['34,30', 'Wire locker'], ['33,32', 'Satchel']],
  corridor: [['11,2', 'Emergency box'], ['26,2', 'Maintenance locker'], ['2,11', 'Abandoned bag'],
    ['34,11', 'Service drawer'], ['2,23', 'Utility box'], ['34,23', 'Emergency cabinet'],
    ['11,32', 'Tool case'], ['26,32', 'Freight trunk']],
};

export const containerSites = Object.entries(sites).flatMap(([room, entries]) =>
  entries.map(([tile, label], index) => ({ id: `${room}-${index + 1}`, room, tile, label })));

function seededRandom(seed) {
  let value = seed >>> 0;
  return limit => {
    // Deterministic PRNG for replayable placement. The seed stays server-side.
    value = (value + 0x6D2B79F5) >>> 0;
    let mixed = Math.imul(value ^ (value >>> 15), value | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return Math.floor(((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32 * limit);
  };
}

export function allocateContainers(seed, stock) {
  const random = seededRandom(seed);
  const items = shuffle(Object.keys(ITEMS).flatMap(item => Array(stock[item]).fill(item)), random);
  if (items.length !== 13) throw new Error('Lockdown Protocol requires exactly 13 items');
  const roomSpots = Object.keys(sites).filter(room => room !== 'corridor')
    .map(room => `${room}-${1 + random(sites[room].length)}`);
  const corridorSpots = shuffle(containerSites.filter(site => site.room === 'corridor').map(site => site.id), random);
  const loot = new Map([...roomSpots, ...corridorSpots.slice(0, 5)].map((id, index) => [id, items[index]]));
  return Object.fromEntries(containerSites.map(({ id }) => [id, { item: loot.get(id) ?? null, searched: false }]));
}

export function nearbyContainers(state, player, board) {
  const adjacencies = board.neighbors(player.position, state.routing, false);
  const room = board.roomAt(player.position);
  return containerSites.filter(({ tile }) => board.roomAt(tile) === room &&
    (tile === player.position || adjacencies.includes(tile)));
}

export function searchContainer(state, player, target, board, config) {
  const site = nearbyContainers(state, player, board).find(({ id }) => id === target);
  const record = site && state.containers[site.id];
  requireRule(record && !record.searched && player.inventory.length < config.inventoryCapacity,
    'Choose an available container nearby.');
  const item = record.item;
  record.searched = true;
  record.item = null;
  if (!item) {
    player.feedback = 'The container was empty.';
    return;
  }
  if (item === 'walkie' && !hasItem(player, 'walkie')) player.radioSince = state.radio.nextId;
  player.inventory.push(item);
  player.feedback = `You found a ${ITEMS[item]}.`;
}

import { shuffle } from '../random.js';
import { ITEMS } from './config.js';

export function createCaches(config, population, random) {
  const rooms = Object.keys(config.map.rooms);
  const caches = Object.fromEntries(rooms.map(room => [room, []]));
  const stock = config.itemsByPopulation[population];
  const items = shuffle(Object.keys(ITEMS).flatMap(id => Array(stock[id]).fill(id)), random);
  const placements = shuffle(rooms, random);
  items.forEach((id, index) => caches[placements[index % placements.length]].push(id));
  return caches;
}

export const hasItem = (player, item) => player.inventory.includes(item);

export function searchCache(state, player, room) {
  const item = state.caches[room].shift();
  player.searched.push(room);
  if (!item) {
    player.feedback = 'You found nothing in this cache.';
    return;
  }
  if (item === 'walkie' && !hasItem(player, 'walkie')) player.radioSince = state.radio.nextId;
  player.inventory.push(item);
  player.feedback = `You found a ${ITEMS[item]}.`;
}

// Call after all eligibility checks so failed actions never spend an item.
export function consume(player, item) {
  player.inventory.splice(player.inventory.indexOf(item), 1);
}

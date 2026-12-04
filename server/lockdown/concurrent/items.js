import { EXPANDED_MAP } from '../../maps.js';
import { requireRule } from '../../lobby.js';
import { shuffle } from '../../random.js';
import { containerSites } from '../containers.js';
import { ITEM_LABELS } from './config.js';
import { CONCURRENT_MAP, xy } from './geometry.js';

const newSpots = {
  corridor: ['5,8', '15,13', '24,4', '35,13', '45,16', '4,28', '17,29', '34,27',
    '45,29', '14,33', '24,41', '35,40', '6,41', '46,40', '21,22', '30,24'],
  underground: ['5,5', '12,4', '16,5', '22,5', '5,11', '15,10', '21,11', '5,16', '13,17', '23,16'],
};
const retainedCorridorSpots = ['11,4','37,4','4,11','45,11','4,24','45,24','11,41','37,41'];
export const lootSites = [
  ...containerSites.map(site => {
    if (site.room === 'corridor') return { ...site, kind: 'corridor', floor: 'L0',
      tile: retainedCorridorSpots[Number(site.id.split('-')[1]) - 1] };
    const [x,y] = xy(site.tile), [oldX,oldY] = EXPANDED_MAP.rooms[site.room], [newX,newY] = CONCURRENT_MAP.rooms[site.room];
    return { ...site, kind: 'room', floor: 'L0', tile: `${x - oldX + newX},${y - oldY + newY}` };
  }),
  ...Object.entries(newSpots).flatMap(([kind, tiles]) => tiles.map((tile, i) => ({
    id: `${kind}-cache-${i + 1}`, floor: kind === 'underground' ? 'B1' : 'L0', tile,
    label: kind === 'underground' ? 'Maintenance cache' : 'Service locker', kind,
  }))),
];

export function weightedChoice(values, weightOf, random) {
  const total = values.reduce((sum, value) => sum + weightOf(value), 0);
  if (total < 1) throw new Error('Weighted pool has no selectable locations');
  let remaining = random(total);
  return values.find(value => (remaining -= weightOf(value)) < 0);
}

export function setupLoot(state, config, random, board) {
  const eligible = lootSites.filter(site => board.has(site.floor, site.tile));
  const places = [...eligible];
  state.containers = Object.fromEntries(eligible.map(site => [site.id, { searched: false, item: null }]));
  state.items = {};
  const stock = shuffle(Object.entries(config.lootStock).flatMap(([type, count]) => Array(count).fill(type)), random);
  stock.forEach((type, index) => {
    const site = weightedChoice(places, spot => config.lootWeights[spot.kind], random);
    places.splice(places.indexOf(site), 1);
    const id = `loot-${index + 1}`;
    state.items[id] = { id, type, status: 'hidden', container: site.id };
    state.containers[site.id].item = id;
  });
}

export const held = (state, player) => Object.values(state.items).filter(item =>
  item.status === 'held' && item.owner === player.id);
export const owns = (state, player, type) => held(state, player).some(item => item.type === type);
export function takeItem(state, player, item, config) {
  requireRule(held(state, player).length < config.inventoryCapacity, 'Inventory is full.');
  if (item.type === 'walkie' && !owns(state, player, 'walkie')) player.radioSince = state.radio.next;
  Object.assign(item, { status: 'held', owner: player.id });
  delete item.floor;
  delete item.tile;
}

export function releaseItem(state, player, item, status) {
  item.status = status;
  delete item.owner;
  if (status === 'dropped') Object.assign(item, { floor: player.floor, tile: player.position });
  if (item.type === 'flashlight' && !owns(state, player, 'flashlight')) player.flashlight = false;
}
export const inventoryView = (state, player) => held(state, player).map(({ id, type }) => ({ id, type, label: ITEM_LABELS[type] }));

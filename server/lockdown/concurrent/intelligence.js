import { requireRule } from '../../lobby.js';
import { shuffle } from '../../random.js';
import { canAct } from '../health.js';
import { OBJECTIVES } from './geometry.js';
import { weightedChoice } from './items.js';

export const siteLabels = {
  after: ['Bar cabinet', 'Booth compartment', 'DJ console', 'Lost property', 'Beverage refrigerator',
    'Service drawer', 'Security terminal', 'Storage cabinet', 'Coat storage', 'Staff station'],
  kitchen: ['Preparation station', 'Pantry cabinet', 'Staff locker', 'Refrigerator compartment', 'Utility drawer',
    'Service terminal', 'Dry storage', 'Cleaning cabinet', 'Equipment shelf', 'Waste inspection area'],
};

export function setupIntelligence(state, config, random) {
  const killer = state.players.find(player => player.role === 'Killer');
  const others = shuffle(state.players.filter(player => player !== killer), random);
  state.intelligence = Object.fromEntries(Object.entries(OBJECTIVES.intelligence).map(([room, tiles], index) => {
    const indices = Array.from({ length: config.identificationLocations }, (_, i) => i);
    const secret = weightedChoice(indices, i => config.identificationWeights?.[i] ?? 1, random);
    if (indices.length > tiles.length) throw new Error('Intelligence locations exceed valid placement');
    return [room, { exhausted: [], found: false, secret, candidates: shuffle(
      [killer, ...others.slice(index * 2, index * 2 + 2)].map(player => player.character), random) }];
  }));
  const [a,b] = Object.values(state.intelligence).map(record => record.candidates);
  const shared = a.filter(name => b.includes(name));
  if (new Set(a).size !== 3 || new Set(b).size !== 3 || shared.length !== 1 || shared[0] !== killer.character) {
    throw new Error('Evidence does not uniquely identify the Killer');
  }
}

export function discover(state, record, room, index, board) {
  requireRule(!record.found && !record.exhausted.includes(index), 'This intelligence location is exhausted.');
  record.exhausted.push(index);
  if (index !== record.secret) return false;
  record.found = true;
  for (const target of state.players) {
    if (canAct(target) && board.roomAt(target.floor, target.position) === room) {
      target.intelligence.push({ id: room, label: room === 'after' ? 'Clue 01 · Access record' : 'Clue 02 · Staff log',
        candidates: record.candidates });
    }
  }
  return true;
}

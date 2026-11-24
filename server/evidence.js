import { DOMAINS, ROOMS } from './config.js';
import { shuffle } from './random.js';

const CATEGORIES = {
  who: { label: 'Suspect', subject: 'The person responsible' },
  weapon: { label: 'Weapon', subject: 'The weapon used' },
  room: { label: 'Room', subject: 'The crime scene' },
};

export function casePools(config) {
  return { who: config.suspects, weapon: config.weapons, room: DOMAINS.map(id => ROOMS[id]) };
}

export function generateEvidence(solution, pools, random) {
  const constraints = [];
  for (const [type, count] of [['who', 3], ['weapon', 3], ['room', 2]]) {
    const other = shuffle(pools[type].filter(value => value !== solution[type]), random);
    for (let partition = 0; partition < count; partition++) {
      const excluded = other.filter((_, index) => index % count === partition);
      const included = pools[type].filter(value => !excluded.includes(value));
      const subject = CATEGORIES[type].subject;
      const evidenceId = constraints.length;
      constraints.push({
        A: { evidenceId, type, operator: 'exclude', values: excluded, text: `${subject} matches none of the following: ${excluded.join(', ')}.` },
        B: { evidenceId, type, operator: 'include', values: included, text: `${subject} is restricted to this list: ${included.join(', ')}.` },
      });
    }
  }
  // Room assignment is independent of the clue text or its logical category.
  const library = Object.fromEntries(shuffle(DOMAINS, random).map((id, index) => [id, constraints[index]]));
  validateEvidence(library, solution, pools);
  return library;
}

export function allows(clue, value) {
  return clue.operator === 'include' ? clue.values.includes(value) : !clue.values.includes(value);
}

export function validateEvidence(library, solution, pools) {
  const domains = DOMAINS.map(id => library[id]);
  if (domains.some(pair => !pair?.A || !pair?.B || pair.A.type !== pair.B.type ||
      !Object.hasOwn(pools, pair.A.type) ||
      pools[pair.A.type].some(value => allows(pair.A, value) !== allows(pair.B, value)))) {
    throw new Error('Evidence variants must be equivalent');
  }
  for (let mask = 0; mask < 2 ** DOMAINS.length; mask++) {
    const clues = domains.map((pair, index) => pair[(mask & (1 << index)) ? 'B' : 'A']);
    for (const [type, pool] of Object.entries(pools)) {
      const remaining = pool.filter(value => clues.every(clue => clue.type !== type || allows(clue, value)));
      if (remaining.length !== 1 || remaining[0] !== solution[type]) throw new Error('Evidence has no unique case solution');
    }
  }
}

export function dealHands(players, solution, pools, random) {
  const count = 3;
  const deck = shuffle(Object.entries(pools).flatMap(([type, values]) => values
    .filter(name => name !== solution[type]).map(name => ({ type: CATEGORIES[type].label, name }))), random);
  // The historical catalog only contains 22 unique non-solution entries. Separate hands
  // can overlap when the catalog is smaller than the full deal; each hand is distinct.
  return players.map((_, seat) => deck.length >= players.length * count
    ? deck.slice(seat * count, seat * count + count)
    : shuffle(deck, random).slice(0, count));
}

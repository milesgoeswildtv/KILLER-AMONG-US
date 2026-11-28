import { gamePieces, suspects } from '../../public/characters.js';
import { TURN_MS } from '../config.js';
import { EXPANDED_MAP } from '../maps.js';

export const ITEMS = Object.freeze({ healthPack: 'Health Pack', flashlight: 'Flashlight', lockpick: 'Lockpick',
  notepad: 'Notepad', walkie: 'Walkie' });

export const STATIONS = Object.freeze({ vault: 'NW', high: 'NE', workshop: 'SW', back: 'SE' });

// This ruleset is only selectable with local playtest authentication. Numeric
// defaults and enabled experiments can change without changing the engine.
export const LOCKDOWN = {
  approved: false,
  bots: true,
  map: EXPANDED_MAP,
  suspects: suspects.map(s => s.name),
  pieces: gamePieces,
  abilities: Object.fromEntries(suspects.map(s => [s.name, { Survivor: null, Killer: null }])),
  turnMs: TURN_MS,
  botDelayMs: 950,
  hp: 2,
  downedTurns: 5,
  downedClock: 'own',
  crawl: { min: 1, max: 3 },
  distressRange: 18,
  directRescue: true,
  reviveHp: 2,
  playingSight: 6,
  lanternReach: 6,
  downedAura: 18,
  flashlight: { enabled: true, length: 11, cone: 0.86 },
  itemsByPopulation: {
    6: { healthPack: 3, flashlight: 2, lockpick: 1, notepad: 2, walkie: 2 },
    7: { healthPack: 3, flashlight: 2, lockpick: 2, notepad: 2, walkie: 3 },
    8: { healthPack: 4, flashlight: 2, lockpick: 2, notepad: 2, walkie: 3 },
  },
  inventoryCapacity: 4,
  kitchenSupply: 2,
  trap: { damage: 1, quantity: 4, maxActive: 3, allowedAtHatch: false },
  note: { length: 220, perWriter: 2, range: 2 },
  radio: { length: 280, keep: 50, cooldownMs: 1500 },
  privateNotices: 24,
  hatchTile: '19,17',
  hostCanFinish: true,
};

// v2 is a separate local namespace so existing playtests retain their rules
// and the hosted match engine keeps the same release configuration.
export const LOCKDOWN_V2 = {
  ...LOCKDOWN,
  revision: 2,
  roomCapacity: { maximum: 3, casinoExempt: true, includeDowned: true },
  generator: { units: 6, perCycle: [0, 2, 3, 6] },
  directRescue: false,
  itemStock: LOCKDOWN.itemsByPopulation[8],
  ceremony: { pauseMs: 4500 },
  remnant: { range: 3, cooldown: 3 },
  healingSignatures: true,
  inventoryCapacity: 2,
  kitchenSupply: 3,
};

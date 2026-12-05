import { ITEMS, LOCKDOWN_V2 } from '../config.js';
import { CONCURRENT_MAP, LOCKDOWN_ROOMS, OBJECTIVES } from './geometry.js';

export const ITEM_LABELS = { ...ITEMS, tiltJuice: 'Tilt Juice' };

export const CIRCUITS = {
  control: ['vault', 'high'],
  after: ['vault', 'workshop'],
  kitchen: ['high', 'back'],
  office: ['workshop', 'back'],
};

export const RESOURCE_LOCKDOWN = {
  ...LOCKDOWN_V2,
  revision: 3,
  map: CONCURRENT_MAP,
  bots: true,
  seats: 6,
  spawnSeparation: 7,
  stepMs: 180,
  refreshMs: 120_000,
  graceMs: 300_000,
  naturalMs: 1_200_000,
  absoluteMs: 1_800_000,
  allowance: { survivor: 900_000, killer: 600_000 },
  movement: { pre: { Survivor: 20, Killer: 20 }, survivor: { Survivor: 30, Killer: 30 },
    killer: { Survivor: 20, Killer: 40 } },
  actions: { general: 1, restricted: 1 },
  // Keep the former five-own-turn recovery window in global cycle units.
  downedMs: LOCKDOWN_V2.downedTurns * 120_000,
  downedMovement: 5,
  inventoryCapacity: 4,
  roomMaximum: LOCKDOWN_V2.roomCapacity.maximum,
  generatorCost: 3,
  extractionCost: 7,
  identificationMajority: 3,
  identificationLocations: 10,
  identificationWeights: null,
  killThreshold: 2,
  stationTiles: OBJECTIVES.generators,
  terminalTile: OBJECTIVES.terminal,
  exitTiles: OBJECTIVES.exits,
  closedOnShutdown: LOCKDOWN_ROOMS,
  transitionMP: 1,
  gateMs: 2_000,
  manualMs: 10_000,
  lockpickMs: 3_000,
  healthRestored: 1,
  lootStock: { healthPack: 3, flashlight: 1, lockpick: 1, notepad: 2, walkie: 3, tiltJuice: 3 },
  lootWeights: { room: 3, corridor: 2, underground: 1 },
  itemCost: { healthPack: 1, tiltJuice: 0, flashlight: 0, walkie: 0, notepad: 1, lockpick: 0 },
  hostCanFinish: false,
};

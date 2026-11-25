import { gamePieces, suspects } from '../public/characters.js';
import { EXPANDED_MAP } from './maps.js';

export const ROOMS = {
  vault: 'The Vault', control: 'Control Room', high: 'High Roller Room',
  after: 'Afterhours', casino: 'Casino Floor', kitchen: 'Kitchen',
  workshop: 'Workshop', office: 'Back Office', back: 'Back Room',
};
export const DOMAINS = Object.keys(ROOMS).filter(id => id !== 'casino');
export const TURN_MS = 45_000;
export const CONFERENCE = { rounds: 6, discussion: 60_000, voting: 30_000, testimony: 25_000 };
export const MIN_PLAYERS = 6;
export const MAX_PLAYERS = 8;
export const FOG_RADIUS = 6;
export const CLUE_THRESHOLD = 3;
export const success = die => die === 1 || die === 6;

// Existing repository pools and lab geometry for provisional play.
export const LAB = {
  approved: false,
  suspects: suspects.map(s => s.name),
  weapons: ['Casino Chips', 'Ban Hammer', 'Broken Bottle', 'Pool Cue', 'Ethernet Cable',
    'Trophy', 'Wrench', 'Heavy Ashtray', 'Letter Opener'],
  pieces: gamePieces,
  bots: true,
  clueAccounting: 'personal',
  retryAfterFailure: false,
  map: EXPANDED_MAP,
};

// Replace this value with the reviewed release data when the manifesto inputs are supplied.
export const RELEASE = null;

export function gameConfig(local, hostedPlaytest = false) {
  if (local) return LAB;
  if (RELEASE?.approved) return RELEASE;
  return hostedPlaytest ? LAB : null;
}

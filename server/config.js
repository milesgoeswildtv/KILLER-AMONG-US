import { gamePieces, suspects } from '../public/characters.js';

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
  map: {
    width: 29, height: 27,
    rooms: {
      vault: [2, 2, 6, 5], control: [13, 2, 6, 5], high: [24, 2, 5, 5],
      after: [2, 12, 6, 5], casino: [13, 12, 6, 5], kitchen: [24, 12, 5, 5],
      workshop: [2, 22, 6, 5], office: [13, 22, 6, 5], back: [24, 22, 5, 5],
    },
    doors: {
      vault: { A: [[7, 4, 8, 4]], B: [[5, 6, 5, 7]] },
      control: { A: [[16, 6, 16, 7]], B: [[13, 4, 12, 4], [18, 4, 19, 4]] },
      high: { A: [[26, 6, 26, 7]], B: [[24, 4, 23, 4]] },
      after: { A: [[7, 14, 8, 14]], B: [[5, 12, 5, 11], [5, 16, 5, 17]] },
      casino: { both: [[16, 12, 16, 11], [18, 14, 19, 14], [16, 16, 16, 17], [13, 14, 12, 14]] },
      kitchen: { A: [[24, 14, 23, 14]], B: [[26, 12, 26, 11], [26, 16, 26, 17]] },
      workshop: { A: [[5, 22, 5, 21]], B: [[7, 24, 8, 24]] },
      office: { A: [[16, 22, 16, 21]], B: [[13, 24, 12, 24], [18, 24, 19, 24]] },
      back: { A: [[24, 24, 23, 24]], B: [[26, 22, 26, 21]] },
    },
    starts: [[16, 11], [12, 14], [19, 14], [16, 17], [15, 11], [12, 15], [19, 15], [15, 17]],
    walls: [],
  },
};

// Replace this value with the reviewed release data when the manifesto inputs are supplied.
export const RELEASE = null;

export function gameConfig(local, hostedPlaytest = false) {
  if (local) return LAB;
  if (RELEASE?.approved) return RELEASE;
  return hostedPlaytest ? LAB : null;
}

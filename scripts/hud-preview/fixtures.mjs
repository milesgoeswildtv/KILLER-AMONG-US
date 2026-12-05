import { createMatch } from '../../server/lobby.js';
import { apply, concurrentConfig as config, view } from '../../server/lockdown/concurrent/match.js';
import { setupIntelligence } from '../../server/lockdown/concurrent/intelligence.js';
import { beginLockdown, beginManual } from '../../server/lockdown/concurrent/lifecycle.js';
import { concurrentBoard as board, OBJECTIVES } from '../../server/lockdown/concurrent/geometry.js';
import { gamePieces } from '../../public/characters.js';

export const fixtures = ['survivor', 'hidden-killer', 'identification-window', 'survivor-lockdown', 'killer-lockdown',
  'final-minute', 'lockout', 'injured', 'down', 'knocked-out', 'revivable', 'reviving', 'last-chance', 'dead', 'escaped',
  'items', 'statuses', 'terminal', 'killer-terminal', 'extraction', 'tunnel-closed', 'tunnel-release'];

const identity = { subject: 'hud-lab', name: 'Playtest seat' };
const modes = new Set(fixtures);

export function createFixture(mode) {
  if (!modes.has(mode)) return null;
  const start = Date.now() - 178_000;
  const now = Date.now();
  const state = createMatch('HUD234', identity);
  let seed = 500;
  const random = limit => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % limit;
  };
  const me = state.players[0];
  const command = (action, data, time = now) => apply(state, identity.subject,
    { action, ...data, epoch: state.epoch, seq: me.seq }, config, board, time, { random });
  command('fillBots');
  command('ready', { ready: true });
  command('start', {}, start);
  const killer = mode === 'hidden-killer' || mode === 'killer-terminal' || mode === 'killer-lockdown' || mode === 'final-minute';
  const otherKiller = state.players.slice(1).find(player => player.role === 'Killer') ?? state.players[1];
  state.players.slice(1).forEach(player => { player.role = !killer && player === otherKiller ? 'Killer' : 'Survivor'; });
  me.role = killer ? 'Killer' : 'Survivor';
  const otherSam = state.players.slice(1).find(player => player.character === 'Sam');
  if (otherSam) otherSam.character = me.character;
  me.character = 'Sam';
  me.piece = gamePieces.Sam;
  setupIntelligence(state, config, random);
  me.position = OBJECTIVES.generators.vault;
  me.mp = 13;
  me.kap = killer ? 1 : 0;
  state.cycle = 1;
  state.generators.vault.progress = 1;
  state.generators.high.progress = 3;
  state.generators.back.sabotaged = true;

  const power = (...rooms) => rooms.forEach(room => { state.generators[room].progress = config.generatorCost; });
  const restore = () => {
    power('vault', 'high', 'workshop', 'back');
    state.firstFullPowerAt = now - 64_000;
  };
  const inventory = (...types) => types.forEach((type, index) => {
    state.items['lab-' + index] = { id: 'lab-' + index, type, status: 'held', owner: me.id };
  });
  if (['items', 'statuses'].includes(mode)) {
    inventory('tiltJuice', 'flashlight');
    me.flashlight = true;
  }
  if (mode === 'statuses') {
    inventory('walkie', 'notepad');
    me.statusEffects = [
      { id: 'stunned', endsAt: now + 17_000 },
      { id: 'crippled', endsAt: now + 27_000 },
      { id: 'tracked', endsAt: now + 35_000 },
      { id: 'blinded', endsAt: now + 12_000 },
      { id: 'protected', endsAt: now + 45_000 },
      { id: 'silenced', untilRefresh: true },
    ];
  }
  if (mode === 'injured') me.hp = 1;
  if (mode === 'down') Object.assign(me, { hp: 0, mp: config.downedMovement, downUntil: now + 42_000 });
  if (['knocked-out', 'revivable', 'reviving', 'dead'].includes(mode)) {
    Object.assign(me, { hp: 0, mp: 0, ap: 0, dead: true, deaths: mode === 'dead' ? 2 : 1 });
    if (['revivable', 'reviving'].includes(mode)) {
      power('vault', 'workshop');
      me.position = board.upper.anchor('after');
    }
  }
  if (mode === 'last-chance') Object.assign(me, { hp: 1, deaths: 1 });
  if (mode === 'escaped') Object.assign(me, { escaped: true, mp: 0, ap: 0 });
  if (['terminal', 'killer-terminal'].includes(mode)) {
    power('workshop', 'back');
    me.position = OBJECTIVES.terminal;
  }
  if (['identification-window', 'survivor-lockdown', 'killer-lockdown', 'final-minute', 'extraction', 'lockout'].includes(mode)) {
    restore();
    me.position = config.exitTiles.A;
    state.exits.A.progress = 3;
    me.intelligence.push({ id: 'after', label: 'Clue 01 · Access record', candidates: state.intelligence.after.candidates });
  }
  if (mode === 'survivor-lockdown') beginLockdown(state, 'survivor', now - 30_000, config);
  if (['killer-lockdown', 'final-minute'].includes(mode)) beginLockdown(state, 'killer', now - 35_000, config);
  if (mode === 'final-minute') state.deadline = now + 44_000;
  if (mode === 'lockout') {
    beginLockdown(state, 'killer', now - 600_000, config);
    Object.assign(state, { phase: 'finished', finishReason: 'lockout', finishedAt: now });
    Object.assign(me, { hp: 0, mp: 0, ap: 0, dead: true, deaths: 1 });
  }
  if (mode === 'tunnel-release' || mode === 'tunnel-closed') {
    power('vault', 'high');
    Object.assign(me, { floor: 'B1', position: '8,4' });
    state.gates['north-rail'].state = 'closed';
    if (mode === 'tunnel-release') beginManual(state, me, state.gates['north-rail'], now - 2_000, config.manualMs, 1);
  }
  function snapshot() {
    const result = view(state, identity, config, board);
    if (mode === 'reviving' && me.dead) {
      result.me.hud.recovery = { state: 'reviving', afterhours: 'powered', endsAt: now + 14_000 };
    }
    return result;
  }
  return { command, snapshot };
}

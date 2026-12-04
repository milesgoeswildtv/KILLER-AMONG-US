import { MAX_PLAYERS, MIN_PLAYERS } from './config.js';
import { cell } from './board.js';
import { shuffle } from './random.js';

export class GameError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

export function requireRule(condition, message, status) {
  if (!condition) throw new GameError(message, status);
}

export const findPlayer = (state, subject) => state.players.find(p => p.subject === subject);
export const activePlayer = state => state.players[state.turn];
const botNames = ['Tony [BOT]', 'Vanta [BOT]', 'House Bot', 'Dealer Bot', 'Bot 5'];

function addPlayer(state, identity, bot = false) {
  requireRule(state.players.length < MAX_PLAYERS, 'This lobby is full.');
  state.players.push({ subject: identity.subject, id: crypto.randomUUID(),
    name: identity.name || `Player ${state.players.length + 1}`, ready: bot, bot, seq: 0 });
}

export function createMatch(code, identity) {
  const state = { code, host: identity.subject, phase: 'lobby', epoch: 0, players: [] };
  addPlayer(state, identity);
  return state;
}

export function joinMatch(state, identity, limit = MAX_PLAYERS) {
  if (findPlayer(state, identity.subject)) return false;
  requireRule(state.phase === 'lobby', 'This match has already started.');
  if (state.players.length === limit) {
    const replacement = state.players.findLastIndex(p => p.bot);
    if (replacement !== -1) state.players.splice(replacement, 1);
  }
  requireRule(state.players.length < limit, 'This lobby is full.');
  addPlayer(state, identity);
  if (!state.host) state.host = identity.subject;
  return true;
}

export function commandPlayer(state, subject, command) {
  const player = findPlayer(state, subject);
  requireRule(player, 'Join this lobby first.', 403);
  requireRule(command && typeof command === 'object' && command.epoch === state.epoch && command.seq === player.seq,
    'The match has advanced. Try again.');
  return player;
}

export function applyLobbyAction(state, player, command, config) {
  const subject = player.subject;
  switch (command.action) {
    case 'ready':
      requireRule(state.phase === 'lobby' && typeof command.ready === 'boolean', 'Readiness is only available in the lobby.');
      player.ready = command.ready;
      break;
    case 'fillBots':
    case 'removeBots':
      requireRule(config.bots && state.phase === 'lobby' && state.host === subject,
        'Only the lobby host can manage bots.', 403);
      if (command.action === 'removeBots') state.players = state.players.filter(p => !p.bot);
      else while (state.players.length < (config.seats ?? MIN_PLAYERS)) {
        const name = botNames.find(value => !state.players.some(p => p.bot && p.name === value));
        addPlayer(state, { subject: 'bot:' + crypto.randomUUID(), name }, true);
      }
      break;
    case 'leave':
      requireRule(state.phase === 'lobby' || state.phase === 'finished', 'Seats are reserved while a match is active.');
      if (state.phase === 'finished') return true;
      state.players = state.players.filter(p => p !== player);
      if (state.host === subject) state.host = state.players.find(p => !p.bot)?.subject ?? null;
      if (!state.host) state.players = [];
      break;
    default:
      return false;
  }
  player.seq++;
  return true;
}

export function requireStart(state, player) {
  requireRule(state.phase === 'lobby' && player.subject === state.host, 'Only the host can start the match.', 403);
  requireRule(state.players.length >= MIN_PLAYERS && state.players.every(p => p.ready),
    'Six to eight players must all be ready.');
}

export function drawRoles(state, config, random, equipped, otherRole) {
  const reserved = state.players.map(p => {
    const name = !p.bot && equipped?.[p.subject];
    return name && Object.hasOwn(config.pieces, name) ? name : null;
  });
  const available = shuffle(config.suspects.filter(name => !reserved.includes(name)), random);
  const characters = reserved.map(name => name ?? available.shift());
  const killerSeat = random(state.players.length);
  return characters.map((character, index) => ({ character, piece: reserved[index] ? config.pieces[character] : null,
    role: index === killerSeat ? 'Killer' : otherRole, position: cell(...config.map.starts[index]) }));
}

export function publicSeat(state, player) {
  const { id, name, character, ready, bot, subject } = player;
  return { id, name, character, ready, bot: Boolean(bot), host: subject === state.host };
}

export function matchEnvelope(state, me, config, players) {
  return { code: state.code, matchId: state.matchId, epoch: state.epoch, phase: state.phase, players,
    me: { id: me.id, seq: me.seq, host: state.host === me.subject }, deadline: state.deadline, preview: !config.approved };
}

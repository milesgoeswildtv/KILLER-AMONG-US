import {
  CLUE_THRESHOLD, CONFERENCE, DOMAINS, MAX_PLAYERS, MIN_PLAYERS, ROOMS, TURN_MS, success,
} from './config.js';
import { cell } from './board.js';
import { casePools, dealHands, generateEvidence } from './evidence.js';
import { randomInt, rollDie, shuffle } from './random.js';

export class GameError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

function requireRule(condition, message, status) {
  if (!condition) throw new GameError(message, status);
}

const activePlayer = state => state.players[state.turn];
const findPlayer = (state, subject) => state.players.find(p => p.subject === subject);
const isConference = state => ['discussion', 'voting', 'testimony'].includes(state.phase);
const inFilingWindow = state => ['discussion', 'voting'].includes(state.phase);
const publicClue = clue => ({ text: clue.text });
const botNames = ['Tony [BOT]', 'Vanta [BOT]', 'House Bot', 'Dealer Bot', 'Bot 5'];
const LIGHT_ANNOUNCEMENT_MS = 4500;
const EXPOSURE_PULSE_MS = 2800;

function lightNotice(turn, now, duration) {
  return { turn, expiresAt: now + duration };
}

function visibleNotice(notice, now) {
  const remainingMs = notice?.expiresAt - now;
  return remainingMs > 0 ? { id: notice.turn, remainingMs } : null;
}

function publicLights(state, board, now) {
  const lighting = state.lighting;
  if (!lighting) return null;
  return {
    wing: lighting.wing,
    tiles: [...board.spotlight[lighting.wing]],
    turnsRemaining: lighting.expiresAtTurn - state.completedTurns,
    activation: visibleNotice(lighting.activation, now),
    exposure: visibleNotice(lighting.exposure, now),
  };
}

function addPlayer(state, identity, bot = false) {
  requireRule(state.players.length < MAX_PLAYERS, 'This lobby is full.');
  state.players.push({
    subject: identity.subject, id: crypto.randomUUID(),
    name: identity.name || `Player ${state.players.length + 1}`, ready: bot, bot, seq: 0,
  });
}

export function createMatch(code, identity) {
  const state = { code, host: identity.subject, phase: 'lobby', epoch: 0, players: [] };
  addPlayer(state, identity);
  return state;
}

export function joinMatch(state, identity) {
  if (findPlayer(state, identity.subject)) return false;
  requireRule(state.phase === 'lobby', 'This match has already started.');
  if (state.players.length === MAX_PLAYERS) {
    const replacement = state.players.findLastIndex(p => p.bot);
    if (replacement !== -1) state.players.splice(replacement, 1);
  }
  addPlayer(state, identity);
  if (!state.host) state.host = identity.subject;
  return true;
}

function setPhase(state, phase, deadline) {
  state.phase = phase;
  state.deadline = deadline;
  state.epoch++;
}

function startTurn(state, now) {
  state.die = null;
  state.moved = false;
  state.acted = false;
  state.travel = null;
  setPhase(state, 'turn', now + TURN_MS);
}

function start(state, player, config, now, random, equipped) {
  requireRule(state.phase === 'lobby' && player.subject === state.host, 'Only the host can start the match.', 403);
  requireRule(state.players.length >= MIN_PLAYERS && state.players.every(p => p.ready),
    'Six to eight players must all be ready.');
  const reserved = state.players.map(p => {
    const name = !p.bot && equipped?.[p.subject];
    return name && Object.hasOwn(config.pieces, name) ? name : null;
  });
  const available = shuffle(config.suspects.filter(name => !reserved.includes(name)), random);
  const characters = reserved.map(name => name ?? available.shift());
  const pools = casePools(config);
  const killerSeat = random(state.players.length);
  const solution = {
    who: characters[killerSeat], weapon: pools.weapon[random(pools.weapon.length)],
    room: pools.room[random(pools.room.length)],
  };
  const library = generateEvidence(solution, pools, random);
  const hands = dealHands(state.players, solution, pools, random);
  for (const [index, participant] of state.players.entries()) {
    Object.assign(participant, {
      character: characters[index], piece: reserved[index] ? config.pieces[reserved[index]] : null, role: index === killerSeat ? 'Killer' : 'Investigator',
      position: cell(...config.map.starts[index]), hand: hands[index], found: {},
      feedback: null, roomCheck: null, failed: false,
    });
  }
  Object.assign(state, {
    matchId: crypto.randomUUID(), boardId: config.map.id, turn: 0, rounds: 0, completedTurns: 0, routing: 'A', passageOpen: true,
    lighting: null, library, solution, queue: [], testimony: [], exposedHands: [], conference: null,
    result: null,
  });
  startTurn(state, now);
}

function advanceTurn(state, now) {
  state.completedTurns++;
  if (state.lighting?.expiresAtTurn <= state.completedTurns) state.lighting = null;
  state.turn = (state.turn + 1) % state.players.length;
  if (state.turn === 0) {
    state.rounds++;
    if (state.rounds % CONFERENCE.rounds === 0) {
      state.conference = { votes: {}, chat: [], witness: null };
      state.travel = null;
      setPhase(state, 'discussion', now + CONFERENCE.discussion);
      return;
    }
  }
  startTurn(state, now);
}

function testimonyChoices(state, player) {
  const clues = Object.values(player.found);
  const undisclosed = clues.filter(clue => !state.testimony.some(entry => entry.evidenceId === clue.evidenceId));
  return undisclosed.length ? undisclosed : clues;
}

function publishTestimony(state, witness, clue, now) {
  if (clue) {
    state.testimony.push({ player: witness.id, evidenceId: clue.evidenceId, text: clue.text });
  }
  state.conference = null;
  startTurn(state, now);
}

function selectWitness(state, random) {
  const counts = new Map();
  for (const id of Object.values(state.conference.votes)) counts.set(id, (counts.get(id) ?? 0) + 1);
  const high = Math.max(0, ...counts.values());
  const candidates = state.players.filter(p => (counts.get(p.id) ?? 0) === high);
  return candidates[random(candidates.length)];
}

function resolveAccusations(state, die) {
  for (const { playerId, theory } of state.queue) {
    const player = state.players.find(p => p.id === playerId);
    if (Object.keys(state.solution).every(key => state.solution[key] === theory[key])) {
      state.result = { player: player.id, role: player.role, solution: state.solution };
      state.queue = [];
      state.lighting = null;
      setPhase(state, 'finished', null);
      return true;
    }
    player.failed = true;
    if (player.hand.length && die() === 1) {
      player.hand = [];
      player.feedback = 'Your accusation failed. Your hand was discarded.';
    } else {
      if (player.hand.length) {
        if (!state.exposedHands.some(entry => entry.player === player.id)) {
          state.exposedHands.push({ player: player.id, cards: player.hand });
        }
      }
      player.feedback = 'Your accusation failed.';
    }
  }
  state.queue = [];
  return false;
}

export function advanceClock(state, now, { die = rollDie, random = randomInt } = {}) {
  if (!state.deadline || state.deadline > now) return false;
  switch (state.phase) {
    case 'turn':
      advanceTurn(state, now);
      break;
    case 'discussion':
      setPhase(state, 'voting', now + CONFERENCE.voting);
      break;
    case 'voting':
      if (!resolveAccusations(state, die)) {
        state.conference.witness = selectWitness(state, random).id;
        setPhase(state, 'testimony', now + CONFERENCE.testimony);
      }
      break;
    case 'testimony': {
      const witness = state.players.find(p => p.id === state.conference.witness);
      publishTestimony(state, witness, testimonyChoices(state, witness)[0], now);
      break;
    }
    default:
      return false;
  }
  return true;
}

function movementOptions(state, player, board) {
  const lit = board.spotlight[state.lighting?.wing];
  // Blocking a destination for a concealed occupant would disclose the tile.
  const occupied = new Set(state.players.filter(p => p !== player && lit?.has(p.position)).map(p => p.position));
  return board.routes(player.position, state.die, state.routing, state.passageOpen, occupied);
}

function canFile(state, player, config, board) {
  const recovered = Object.values(player.found);
  const count = config.clueAccounting === 'verified'
    ? new Set([...recovered, ...state.testimony].map(clue => clue.evidenceId)).size
    : recovered.length;
  return inFilingWindow(state) && board.roomAt(player.position) === 'casino' &&
    count >= CLUE_THRESHOLD && (!player.failed || config.retryAfterFailure) &&
    !state.queue.some(entry => entry.playerId === player.id);
}

function roomActions(state, player, board) {
  if (state.phase !== 'turn' || player !== activePlayer(state) || state.acted || !state.die) return [];
  const room = board.roomAt(player.position);
  if (!DOMAINS.includes(room)) return [];
  const actions = [];
  if (!Object.hasOwn(player.found, room)) actions.push('search');
  if (room === 'control') actions.push('routing', 'passages');
  if (room === 'office' && board.spotlight.WEST) actions.push('WEST', 'EAST');
  return actions;
}

function performRoomAction(state, player, board, action, now, die, random) {
  requireRule(roomActions(state, player, board).includes(action), 'That room action is unavailable.');
  const result = die();
  state.acted = true;
  player.roomCheck = { success: success(result) };
  player.feedback = `Rolled ${result}. `;
  if (!success(result)) {
    player.feedback += 'The attempt failed.';
    return;
  }
  if (action === 'search') {
    const room = board.roomAt(player.position);
    player.found[room] = state.library[room][random(2) === 0 ? 'A' : 'B'];
    player.feedback += 'Verified evidence added to your casebook.';
  } else if (action === 'routing') {
    state.routing = state.routing === 'A' ? 'B' : 'A';
    player.feedback += `Door routing changed to ${state.routing}.`;
  } else if (action === 'passages') {
    state.passageOpen = !state.passageOpen;
    player.feedback += state.passageOpen ? 'Secret passages opened.' : 'Secret passages locked.';
  } else {
    state.lighting = {
      wing: action,
      expiresAtTurn: state.completedTurns + state.players.length,
      activation: lightNotice(state.completedTurns, now, LIGHT_ANNOUNCEMENT_MS),
    };
    player.feedback += 'Flood Lights activated.';
  }
}

export function applyAction(state, subject, command, config, board, now, { die = rollDie, random = randomInt, equipped } = {}) {
  const player = findPlayer(state, subject);
  requireRule(player, 'Join this lobby first.', 403);
  requireRule(command && typeof command === 'object' && command.epoch === state.epoch && command.seq === player.seq,
    'The match has advanced. Try again.');
  const { action } = command;
  switch (action) {
    case 'ready':
      requireRule(state.phase === 'lobby' && typeof command.ready === 'boolean', 'Readiness is only available in the lobby.');
      player.ready = command.ready;
      break;
    case 'fillBots':
    case 'removeBots':
      requireRule(config.bots && state.phase === 'lobby' && state.host === subject,
        'Only the lobby host can manage bots.', 403);
      if (action === 'removeBots') state.players = state.players.filter(p => !p.bot);
      else {
        while (state.players.length < MIN_PLAYERS) {
          const name = botNames.find(value => !state.players.some(p => p.bot && p.name === value));
          addPlayer(state, { subject: 'bot:' + crypto.randomUUID(), name }, true);
        }
      }
      break;
    case 'leave':
      requireRule(state.phase === 'lobby' || state.phase === 'finished', 'Seats are reserved while a match is active.');
      if (state.phase === 'finished') return;
      state.players = state.players.filter(p => p !== player);
      if (state.host === subject) state.host = state.players.find(p => !p.bot)?.subject ?? null;
      if (!state.host) state.players = [];
      break;
    case 'start':
      start(state, player, config, now, random, equipped);
      break;
    case 'rematch':
      requireRule(state.phase === 'finished' && state.host === subject, 'Only the host can reopen the lobby.', 403);
      for (const p of state.players) {
        delete p.position;
        delete p.character;
        delete p.role;
        delete p.piece;
        delete p.hand;
        delete p.found;
        delete p.feedback;
        delete p.roomCheck;
        p.ready = Boolean(p.bot);
      }
      for (const key of ['result', 'solution', 'library', 'queue', 'testimony', 'exposedHands', 'travel',
        'lighting', 'conference', 'matchId', 'boardId', 'rounds', 'routing', 'passageOpen', 'turn', 'die']) delete state[key];
      setPhase(state, 'lobby', null);
      break;
    case 'roll':
      requireRule(state.phase === 'turn' && activePlayer(state) === player && !state.die, 'You cannot roll right now.');
      state.die = die();
      player.feedback = null;
      player.roomCheck = null;
      break;
    case 'move': {
      requireRule(state.phase === 'turn' && activePlayer(state) === player && state.die && !state.moved && !state.acted,
        'Movement is unavailable.');
      requireRule(typeof command.to === 'string', 'Choose a legal destination.', 400);
      const routes = movementOptions(state, player, board);
      requireRule(Object.hasOwn(routes, command.to), 'Choose a legal destination.');
      const path = routes[command.to];
      state.travel = { from: player.position, path };
      const lit = board.spotlight[state.lighting?.wing];
      if (lit && path.some((tile, index) => lit.has(tile) && !lit.has(index ? path[index - 1] : player.position))) {
        // Only an anonymous alert is public. The route belongs to the mover.
        state.lighting.exposure = lightNotice(state.completedTurns, now, EXPOSURE_PULSE_MS);
      }
      player.position = command.to;
      state.moved = true;
      break;
    }
    case 'room':
      performRoomAction(state, player, board, command.option, now, die, random);
      break;
    case 'end':
      requireRule(state.phase === 'turn' && activePlayer(state) === player, 'It is not your turn.');
      advanceTurn(state, now);
      break;
    case 'chat': {
      requireRule(state.phase === 'discussion', 'Discussion is closed.');
      const text = typeof command.text === 'string' ? command.text.trim() : '';
      requireRule(text.length > 0 && text.length <= 500, 'Enter a message of up to 500 characters.', 400);
      requireRule(state.conference.chat.filter(message => message.player === player.id).length < 15,
        'You have reached the message limit for this conference.', 429);
      state.conference.chat.push({ player: player.id, text });
      break;
    }
    case 'vote':
      requireRule(state.phase === 'voting' && !state.conference.votes[player.id], 'You cannot cast another vote now.');
      requireRule(state.players.some(p => p.id === command.target), 'Select a player in this match.', 400);
      state.conference.votes[player.id] = command.target;
      break;
    case 'accuse': {
      requireRule(canFile(state, player, config, board), 'You cannot file an accusation now.');
      const { weapon, room } = command;
      const who = player.role === 'Killer' ? player.character : command.who;
      const pools = casePools(config);
      requireRule(state.players.some(p => p.character === who) && pools.weapon.includes(weapon) &&
        pools.room.includes(room), 'Select a participating suspect, weapon, and room.', 400);
      state.queue.push({ playerId: player.id, theory: { who, weapon, room } });
      break;
    }
    case 'testify': {
      requireRule(state.phase === 'testimony' && state.conference.witness === player.id, 'You are not the current witness.');
      const choices = testimonyChoices(state, player);
      const clue = choices.find(c => c.text === command.text);
      requireRule(clue || !choices.length, 'Select one of the available clues.', 400);
      publishTestimony(state, player, clue, now);
      break;
    }
    default:
      throw new GameError('Unknown action.', 400);
  }
  player.seq++;
}

export function viewMatch(state, identity, config, board, now = Date.now()) {
  const me = findPlayer(state, identity.subject);
  requireRule(me, 'Join this lobby first.', 403);
  const lobby = state.phase === 'lobby';
  const conference = isConference(state);
  const lit = board.spotlight[state.lighting?.wing];
  const players = state.players.map(p => {
    const visible = !lobby && (p === me || conference || lit?.has(p.position));
    return {
      id: p.id, name: p.name, character: p.character, ready: p.ready, bot: Boolean(p.bot), host: p.subject === state.host,
      ...(visible && { position: p.position, ...(p.piece && { piece: p.piece }) }),
    };
  });
  const mine = { id: me.id, seq: me.seq, host: state.host === identity.subject };
  const view = {
    code: state.code, matchId: state.matchId, epoch: state.epoch, phase: state.phase, players,
    me: mine, deadline: state.deadline, preview: !config.approved,
  };
  if (lobby) return { ...view, bots: Boolean(config.bots) };

  const turn = state.phase === 'turn' && activePlayer(state) === me;
  const exposed = state.exposedHands.find(hand => hand.player === me.id);
  Object.assign(mine, {
    role: me.role, position: me.position, evidence: Object.values(me.found).map(publicClue),
    hand: me.role === 'Killer' && !exposed ? me.hand.map(() => null) : me.hand,
    feedback: me.feedback, roomCheck: me.roomCheck ?? null,
    die: turn ? state.die : null, actions: roomActions(state, me, board),
    routes: turn && state.die && !state.moved && !state.acted ? movementOptions(state, me, board) : {},
    canAccuse: canFile(state, me, config, board),
    filed: inFilingWindow(state) && state.queue.some(entry => entry.playerId === me.id),
    travel: turn ? state.travel : null,
  });
  Object.assign(view, {
    round: state.rounds + (state.phase === 'turn' ? 1 : 0),
    active: state.phase === 'turn' ? activePlayer(state).id : null,
    map: board.publicMap, routing: state.routing, passageOpen: state.passageOpen,
    lights: publicLights(state, board, now),
    pools: { ...casePools(config), who: state.players.map(p => p.character) },
    publicCase: { testimony: state.testimony.map(({ player, text }) => ({ player, text })), hands: state.exposedHands },
    result: state.result,
  });
  if (conference) {
    const { chat, votes, witness } = state.conference;
    view.conference = { chat, witness, voted: Object.hasOwn(votes, me.id) };
    if (witness === me.id) mine.testimonyChoices = testimonyChoices(state, me).map(publicClue);
  }
  return view;
}

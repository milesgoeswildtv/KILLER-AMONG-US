import { activePlayer, applyLobbyAction, commandPlayer, drawRoles, findPlayer, GameError, matchEnvelope,
  publicSeat, requireRule, requireStart } from '../lobby.js';
import { randomInt, rollDie } from '../random.js';
import { ITEMS, STATIONS } from './config.js';
import { movementAllowance, playerAbility } from './abilities.js';
import { canAct, downed, expireDowned, recover, revivable, standing, startingHealth } from './health.js';
import { consume, createCaches, hasItem, searchCache } from './inventory.js';
import { createPower, operational, restoreStation, stationRestored, viewPower } from './power.js';
import { canPlaceTrap, moveThroughTraps, placeTrap } from './traps.js';
import { communicationView, leaveNote, sendRadio, yell } from './communication.js';
import { adjacent, bearings, canSee, coords, visionFor } from './visibility.js';

function startTurn(state, now, config) {
  Object.assign(state, { phase: 'turn', deadline: now + config.turnMs, die: null,
    moved: false, acted: false, travel: null });
  state.epoch++;
}

function start(state, player, config, now, random, equipped) {
  requireStart(state, player);
  const assignments = drawRoles(state, config, random, equipped, 'Survivor');
  for (const [index, participant] of state.players.entries()) {
    const assignment = assignments[index];
    Object.assign(participant, assignment, startingHealth(config), { feedback: null, inventory: [], searched: [],
      facing: 'N', flashlight: false, distress: [], observations: [], notesWritten: 0, radioSince: 1, lastRadio: null,
      trapStock: assignment.role === 'Killer' ? config.trap.quantity : 0 });
  }
  Object.assign(state, { matchId: crypto.randomUUID(), boardId: config.map.id, turn: 0, completedTurns: 0,
    rounds: 0, routing: 'A', passageOpen: true, power: createPower(), caches: createCaches(config, state.players.length, random),
    kitchenSupply: config.kitchenSupply, traps: [], notes: [], radio: { nextId: 1, messages: [] } });
  startTurn(state, now, config);
}

function finish(state) {
  Object.assign(state, { phase: 'finished', deadline: null, travel: null });
  state.epoch++;
}

function advanceTurn(state, now, config) {
  expireDowned(state, activePlayer(state), config);
  state.completedTurns++;
  if (!state.players.some(p => p.role === 'Survivor' && canAct(p))) {
    finish(state);
    return;
  }
  do {
    state.turn = (state.turn + 1) % state.players.length;
    if (state.turn === 0) state.rounds++;
  } while (!canAct(activePlayer(state)));
  startTurn(state, now, config);
}

export function advanceLockdownClock(state, config, now) {
  if (state.phase !== 'turn' || state.deadline > now) return false;
  advanceTurn(state, now, config);
  return true;
}

const hasTurn = (state, player) => state.phase === 'turn' && player === activePlayer(state) && canAct(player);

function rescueTargets(state, player, board, config) {
  if (!config.directRescue || player.role !== 'Survivor') return [];
  return state.players.filter(target => downed(target) && adjacent(state, board, player.position, target.position) &&
    canSee(state, player, target.position, board, config));
}

function availableActions(state, player, board, config) {
  if (!hasTurn(state, player) || state.acted) return [];
  if (downed(player)) return state.die ? [] : ['yell', 'crawl'];
  const actions = [];
  if (config.flashlight.enabled && hasItem(player, 'flashlight')) actions.push('flashlight');
  if (!state.die) return actions;
  const room = board.roomAt(player.position);
  const powered = operational(state.power, room, state.completedTurns);
  if (Object.hasOwn(STATIONS, room) && !stationRestored(state.power, room)) actions.push('activatePower');
  if (room && !player.searched.includes(room) && player.inventory.length < config.inventoryCapacity) actions.push('searchCache');
  if (room === 'control' && powered) actions.push('passages');
  if (canPlaceTrap(state, player, config)) actions.push('placeTrap');
  if (hasItem(player, 'notepad') && player.notesWritten < config.note.perWriter) actions.push('leaveNote');
  if (player.hp < config.hp) {
    if (hasItem(player, 'healthPack')) actions.push('heal');
    if (room === 'kitchen' && powered && state.kitchenSupply > 0) actions.push('kitchenHeal');
  }
  if (player.role === 'Survivor' && room === 'after' && powered && hasItem(player, 'healthPack') &&
    state.players.some(revivable)) actions.push('revive');
  if (rescueTargets(state, player, board, config).length) actions.push('rescue');
  if (player.role === 'Survivor' && room === 'casino' && powered && player.position === config.hatchTile) actions.push('escape');
  return actions;
}

function routes(state, player, board, config) {
  if (!hasTurn(state, player) || !state.die || state.moved || state.acted) return {};
  // A hidden token must not appear indirectly as an unavailable destination.
  const occupied = new Set(state.players.filter(other => other !== player && canAct(other) &&
    canSee(state, player, other.position, board, config)).map(other => other.position));
  return board.routes(player.position, movementAllowance(config, player, state.die), state.routing, state.passageOpen, occupied);
}

function move(state, player, command, board, config) {
  const legal = routes(state, player, board, config);
  requireRule(typeof command.to === 'string' && Object.hasOwn(legal, command.to), 'Choose a legal destination.');
  const before = player.position;
  const wasDowned = downed(player);
  const path = moveThroughTraps(state, player, legal[command.to], config);
  const [x,y] = coords(path.at(-1));
  const [a,b] = coords(path.at(-2) ?? before);
  if (Math.abs(x-a) + Math.abs(y-b) === 1) player.facing = x > a ? 'E' : x < a ? 'W' : y > b ? 'S' : 'N';
  state.travel = { from: before, path };
  state.moved = true;
  if (wasDowned || path.length !== legal[command.to].length || downed(player)) state.acted = true;
}

function roomAction(state, player, command, board, config, now, random) {
  const { option } = command;
  requireRule(availableActions(state, player, board, config).includes(option), 'That action is unavailable.');
  const room = board.roomAt(player.position);
  switch (option) {
    case 'crawl':
      state.die = config.crawl.min + random(config.crawl.max - config.crawl.min + 1);
      player.feedback = 'Choose where to crawl.';
      return;
    case 'flashlight':
      requireRule(typeof command.facing === 'string' && (command.facing === 'off' || Object.hasOwn(bearings, command.facing)),
        'Choose a direction.', 400);
      player.flashlight = command.facing !== 'off';
      if (player.flashlight) player.facing = command.facing;
      return;
    case 'activatePower':
      restoreStation(state.power, room);
      player.feedback = 'Power station restored.';
      break;
    case 'passages':
      state.passageOpen = !state.passageOpen;
      player.feedback = state.passageOpen ? 'Secret passages opened.' : 'Secret passages locked.';
      break;
    case 'searchCache':
      searchCache(state, player, room);
      break;
    case 'kitchenHeal':
      state.kitchenSupply--;
      recover(player, player.hp + 1);
      player.feedback = 'You recovered one HP.';
      break;
    case 'heal':
      consume(player, 'healthPack');
      recover(player, player.hp + 1);
      player.feedback = 'You recovered one HP.';
      break;
    case 'revive': {
      const recipient = state.players.find(other => other.id === command.target && revivable(other));
      requireRule(recipient, 'Choose an eligible Survivor to revive.');
      consume(player, 'healthPack');
      recover(recipient, config.reviveHp);
      recipient.position = board.anchor('after');
      recipient.feedback = 'A Survivor revived you at Afterhours.';
      player.feedback = 'Revival complete.';
      break;
    }
    case 'rescue': {
      const recipient = rescueTargets(state, player, board, config).find(other => other.id === command.target);
      requireRule(recipient, 'Choose an adjacent Downed Survivor.');
      recover(recipient, 1);
      recipient.feedback = 'A Survivor helped you up.';
      player.feedback = 'Rescue complete.';
      break;
    }
    case 'yell':
      yell(state, player, board, config);
      break;
    case 'placeTrap':
      placeTrap(state, player, board, config);
      break;
    case 'leaveNote':
      leaveNote(state, player, command.text, config);
      break;
    case 'escape':
      player.escaped = true;
      player.feedback = 'You escaped Full Tilt HQ.';
      player.distress = [];
      player.observations = [];
      advanceTurn(state, now, config);
      return;
  }
  state.acted = true;
}

export function applyLockdownAction(state, subject, command, config, board, now,
  { die = rollDie, random = randomInt, equipped } = {}) {
  const player = commandPlayer(state, subject, command);
  if (applyLobbyAction(state, player, command, config)) return;
  switch (command.action) {
    case 'start':
      start(state, player, config, now, random, equipped);
      break;
    case 'finishPlaytest':
      requireRule(config.hostCanFinish && player.subject === state.host && state.phase === 'turn',
        'Only the host can end this development match.', 403);
      finish(state);
      break;
    case 'rematch': {
      requireRule(player.subject === state.host && state.phase === 'finished', 'Only the host can reopen the lobby.', 403);
      const { code, host, epoch, players } = state;
      for (const key of Object.keys(state)) delete state[key];
      Object.assign(state, { code, host, epoch: epoch + 1, phase: 'lobby',
        players: players.map(({ id, name, subject, bot, seq }) => ({ id, name, subject, bot, seq, ready: Boolean(bot) })) });
      return;
    }
    case 'radio':
      requireRule(state.phase === 'turn', 'The channel is closed.');
      sendRadio(state, player, command.text, config, now);
      break;
    case 'roll':
      requireRule(hasTurn(state, player), 'It is not your turn.');
      requireRule(standing(player) && !state.die, 'You cannot roll right now.');
      state.die = die();
      player.feedback = null;
      break;
    case 'move':
      move(state, player, command, board, config);
      break;
    case 'room':
      roomAction(state, player, command, board, config, now, random);
      break;
    case 'end':
      requireRule(hasTurn(state, player), 'It is not your turn.');
      advanceTurn(state, now, config);
      break;
    default:
      throw new GameError('Unknown Lockdown action.', 400);
  }
  player.seq++;
}

export function viewLockdown(state, identity, config, board) {
  const me = findPlayer(state, identity.subject);
  requireRule(me, 'Join this lobby first.', 403);
  const live = state.phase === 'turn';
  const roster = state.players.map(player => {
    const position = live && canAct(player) && (player === me || canSee(state, me, player.position, board, config));
    return { ...publicSeat(state, player), ...(position ? { position: player.position, piece: player.piece } : {}) };
  });
  const view = { ...matchEnvelope(state, me, config, roster), mode: 'lockdown' };
  if (state.phase === 'lobby') return { ...view, bots: config.bots };
  const available = live && canAct(me);
  const turn = hasTurn(state, me);
  const actions = availableActions(state, me, board, config);
  const variation = playerAbility(config, me);
  const power = available ? viewPower(state.power, state.completedTurns) : null;
  const room = board.roomAt(me.position);
  return { ...view, active: available ? activePlayer(state).id : null, round: available ? state.rounds + 1 : null,
    deadline: available ? view.deadline : null, map: board.publicMap,
    routing: available ? state.routing : null, passageOpen: available ? state.passageOpen : null, power,
    hatch: power?.rooms.casino.operational ? { tile: config.hatchTile } : null,
    kitchenSupply: available && room === 'kitchen' && power.rooms.kitchen.operational ? state.kitchenSupply : null,
    result: state.phase === 'finished' ? { escaped: state.players.filter(p => p.escaped).length,
      dead: state.players.filter(p => p.dead).length } : null,
    me: { ...view.me, character: me.character, role: me.role,
      ability: variation ? { name: variation.name, description: variation.description } : null,
      position: me.position, feedback: me.feedback, die: turn ? state.die : null, travel: turn ? state.travel : null,
      allowance: turn ? movementAllowance(config, me, state.die) : null,
      routes: routes(state, me, board, config), actions, canRoll: turn && standing(me) && !state.die,
      hp: me.hp, maxHp: config.hp, status: me.escaped ? 'escaped' : me.dead ? 'dead' : downed(me) ? 'downed' :
        me.hp === config.hp ? 'healthy' : 'injured', deaths: me.deaths, downedRemaining: me.downedRemaining,
      inventory: me.inventory.map(id => ({ id, label: ITEMS[id] })), inventoryCapacity: config.inventoryCapacity,
      vision: available ? visionFor(me, config) : { kind: 'none', reach: 0 },
      observations: available ? me.observations : [],
      ...(me.role === 'Killer' && { trapStock: me.trapStock, traps: state.traps.filter(trap => trap.owner === me.id).map(trap => trap.tile) }),
      reviveTargets: actions.includes('revive') ? state.players.filter(revivable).map(p => p.id) : [],
      rescueTargets: actions.includes('rescue') ? rescueTargets(state, me, board, config).map(p => p.id) : [],
      canFinish: live && config.hostCanFinish && me.subject === state.host,
      ...communicationView(state, available ? me : { ...me, escaped: true }, board, config),
      noteLength: config.note.length, radioLength: config.radio.length,
    } };
}

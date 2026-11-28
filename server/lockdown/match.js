import { activePlayer, applyLobbyAction, commandPlayer, drawRoles, findPlayer, GameError, matchEnvelope,
  publicSeat, requireRule, requireStart } from '../lobby.js';
import { randomInt, rollDie } from '../random.js';
import { ITEMS, STATIONS } from './config.js';
import { movementAllowance, playerAbility } from './abilities.js';
import { canAct, downed, expireDowned, recover, revivable, standing, startingHealth } from './health.js';
import { allocateContainers, nearbyContainers, searchContainer } from './containers.js';
import { consume, createCaches, hasItem, searchCache } from './inventory.js';
import { advanceOperations, createOperations, createPower, hasOperatorSlot, leaveOperation, operational, restoreStation,
  sabotageStation, startOperation, stationRestored, stationSecured, viewPower } from './power.js';
import { hasRoomCapacity } from './occupancy.js';
import { beginReveal, resumeAfterReveal, submitIdentity, viewReveal } from './ceremony.js';
import { canPlaceTrap, moveThroughTraps, placeTrap, recordWitnesses } from './traps.js';
import { communicationView, leaveNote, sendRadio, yell } from './communication.js';
import { presentClass } from './classes.js';
import { signatureTargets, useHealingSignature } from './healing-signatures.js';
import { canPlaceMarker, detectMarkers, placeMarker } from './remnant.js';
import { adjacent, bearings, canSee, coords, visionFor } from './visibility.js';

function startTurn(state, now, config) {
  Object.assign(state, { phase: 'turn', deadline: now + config.turnMs, die: null,
    moved: false, movementSpent: 0, acted: false, travel: null });
  const player = activePlayer(state);
  if (config.remnant) player.ownTurns = (player.ownTurns ?? 0) + 1;
  if (config.healingSignatures) player.signatureUsed = false;
  if (state.operations) {
    for (const operation of Object.values(state.operations)) {
      for (const id of operation.operators) {
        const operator = state.players.find(seat => seat.id === id);
        if (!operator || !standing(operator)) leaveOperation(operation, id);
      }
    }
    advanceOperations(state, player.id, config.generator);
  }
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
    rounds: 0, routing: 'A', passageOpen: true, power: createPower(),
    kitchenSupply: config.kitchenSupply, traps: [], notes: [], radio: { nextId: 1, messages: [] } });
  if (config.generator) state.operations = createOperations();
  if (config.ceremony) state.ceremony = { submissions: {}, revealed: null };
  if (config.itemStock) {
    state.lootSeed = random(2 ** 32);
    state.containers = allocateContainers(state.lootSeed, config.itemStock);
  } else state.caches = createCaches(config, state.players.length, random);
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
  beginReveal(state, config, now);
}

export function advanceLockdownClock(state, config, now) {
  if (!['turn', 'reveal'].includes(state.phase) || state.deadline > now) return false;
  if (state.phase === 'reveal') resumeAfterReveal(state, now);
  else advanceTurn(state, now, config);
  return true;
}

const hasTurn = (state, player) => state.phase === 'turn' && player === activePlayer(state) && canAct(player);

function rescueTargets(state, player, board, config) {
  if (!config.directRescue || player.role !== 'Survivor') return [];
  return state.players.filter(target => downed(target) && adjacent(state, board, player.position, target.position) &&
    canSee(state, player, target.position, board, config));
}

const workingRoom = (state, player) => state.operations &&
  Object.keys(state.operations).find(room => state.operations[room].operators.includes(player.id));

function availableActions(state, player, board, config) {
  if (hasTurn(state, player) && workingRoom(state, player)) return ['leaveGenerator'];
  if (!hasTurn(state, player) || state.acted) return [];
  if (downed(player)) return state.die ? [] : ['yell', 'crawl'];
  const actions = [];
  if (config.flashlight.enabled && hasItem(player, 'flashlight')) actions.push('flashlight');
  if (!config.revision && !state.die) return actions;
  const room = board.roomAt(player.position);
  const powered = operational(state.power, room, state.completedTurns);
  if (Object.hasOwn(STATIONS, room)) {
    if (!stationRestored(state.power, room)) {
      if (!config.generator) actions.push('activatePower');
      else if (hasOperatorSlot(state.operations[room], config.generator)) actions.push('operateGenerator');
    } else if (config.generator && player.role === 'Killer' && !stationSecured(state.power, room)) {
      actions.push('sabotageGenerator');
    }
  }
  if (player.inventory.length < config.inventoryCapacity) {
    if (state.containers) {
      if (nearbyContainers(state, player, board).some(({ id }) => !state.containers[id].searched)) actions.push('searchContainer');
    } else if (room && !player.searched.includes(room)) actions.push('searchCache');
  }
  if (room === 'control' && powered) actions.push('passages');
  if (room === 'office' && powered && state.ceremony && !state.ceremony.revealed &&
      !Object.hasOwn(state.ceremony.submissions, player.id)) actions.push('submitIdentity');
  if (canPlaceTrap(state, player, config)) actions.push('placeTrap');
  if (canPlaceMarker(player, config)) actions.push('setRemnantMarker');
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

function visibility(state, player, board, config) {
  if (!canAct(player)) return () => false;
  if (!config.revision || player.flashlight && !downed(player)) return other =>
    canSee(state, player, other.position, board, config);
  const radius = downed(player) ? config.downedAura : config.playingSight;
  const tiles = board.awareness(player.position, state.routing, false, null, radius);
  return other => tiles.has(other.position);
}

function routes(state, player, board, config) {
  if (!hasTurn(state, player) || !state.die || workingRoom(state, player) ||
      (!config.revision && (state.moved || state.acted)) || (downed(player) && state.acted)) return {};
  // A hidden token must not appear indirectly as an unavailable destination.
  const visible = visibility(state, player, board, config);
  const occupied = new Set(state.players.filter(other => other !== player && canAct(other) && visible(other))
    .map(other => other.position));
  const remaining = movementAllowance(config, player, state.die) - (state.movementSpent ?? 0);
  const legal = board.routes(player.position, remaining, state.routing, state.passageOpen, occupied);
  if (!config.roomCapacity) return legal;
  return Object.fromEntries(Object.entries(legal).filter(([tile]) =>
    hasRoomCapacity(state, player, board.roomAt(tile), board, config, visible)));
}

function move(state, player, command, board, config) {
  const legal = routes(state, player, board, config);
  requireRule(typeof command.to === 'string' && Object.hasOwn(legal, command.to), 'Choose a legal destination.');
  if (config.roomCapacity) requireRule(hasRoomCapacity(state, player, board.roomAt(command.to), board, config),
    'Choose a legal destination.');
  const before = player.position;
  const wasDowned = downed(player);
  const path = moveThroughTraps(state, player, legal[command.to], config);
  detectMarkers(state, player, path, board, config);
  const [x,y] = coords(path.at(-1));
  const [a,b] = coords(path.at(-2) ?? before);
  if (Math.abs(x-a) + Math.abs(y-b) === 1) player.facing = x > a ? 'E' : x < a ? 'W' : y > b ? 'S' : 'N';
  state.travel = { from: before, path };
  state.moved = true;
  if (config.revision) state.movementSpent += path.length;
  if (wasDowned || downed(player) || (!config.revision && path.length !== legal[command.to].length)) state.acted = true;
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
    case 'operateGenerator':
      requireRule(startOperation(state.operations[room], player.id, config.generator), 'Generator is unavailable.');
      player.feedback = 'You are on generator duty.';
      break;
    case 'leaveGenerator':
      leaveOperation(state.operations[room], player.id);
      player.feedback = 'You stepped away from the generator.';
      return;
    case 'sabotageGenerator':
      requireRule(sabotageStation(state.power, room), 'Generator is unavailable.');
      recordWitnesses(state, player, board, config, 'sabotage');
      player.feedback = 'Generator sabotaged.';
      break;
    case 'activatePower':
      restoreStation(state.power, room);
      player.feedback = 'Power station restored.';
      break;
    case 'submitIdentity':
      submitIdentity(state, player, command.target);
      beginReveal(state, config, now);
      break;
    case 'passages':
      state.passageOpen = !state.passageOpen;
      player.feedback = state.passageOpen ? 'Secret passages opened.' : 'Secret passages locked.';
      break;
    case 'searchContainer':
      searchContainer(state, player, command.target, board, config);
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
      if (config.roomCapacity) requireRule(hasRoomCapacity(state, recipient, 'after', board, config),
        'There is no recovery space in Afterhours.');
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
    case 'setRemnantMarker':
      placeMarker(player, config);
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
      requireRule(standing(player) && !state.die && !workingRoom(state, player), 'You cannot roll right now.');
      state.die = die();
      player.feedback = null;
      break;
    case 'move':
      move(state, player, command, board, config);
      break;
    case 'room':
      roomAction(state, player, command, board, config, now, random);
      break;
    case 'healingSignature':
      requireRule(hasTurn(state, player) && !workingRoom(state, player), 'That action is unavailable.');
      if (useHealingSignature(state, player, command.target, board, config)) advanceTurn(state, now, config);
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
  const live = state.phase === 'turn' || state.phase === 'reveal';
  const visible = visibility(state, me, board, config);
  const roster = state.players.map(player => {
    const position = live && canAct(player) && (player === me || visible(player));
    return { ...publicSeat(state, player), ...(position ? { position: player.position, piece: player.piece } : {}) };
  });
  const view = { ...matchEnvelope(state, me, config, roster), mode: 'lockdown',
    ...(config.revision && { rulesVersion: config.revision }) };
  if (state.phase === 'lobby') return { ...view, bots: config.bots };
  const available = live && canAct(me);
  const turn = hasTurn(state, me);
  const actions = availableActions(state, me, board, config);
  const variation = playerAbility(config, me);
  const power = available ? viewPower(state.power, state.completedTurns) : null;
  const room = board.roomAt(me.position);
  const containers = available && state.containers ? nearbyContainers(state, me, board).map(({ id, tile, label }) => ({
    id, tile, label, searched: state.containers[id].searched,
  })) : null;
  const operation = state.operations?.[room];
  const generator = available && operation ? {
    progress: operation.progress, total: config.generator.units, working: operation.operators.includes(me.id),
    secured: stationSecured(state.power, room), online: stationRestored(state.power, room),
  } : null;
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
      ...(config.revision && { containers, generator, characterClass: presentClass(me, config),
        signatureTargets: turn && !generator?.working ? signatureTargets(state, me, board, config).map(target => target.id) : [],
        reveal: viewReveal(state, me, board), remaining: turn && state.die
        ? movementAllowance(config, me, state.die) - state.movementSpent : null }),
      routes: routes(state, me, board, config), actions, canRoll: turn && standing(me) && !state.die && !workingRoom(state, me),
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

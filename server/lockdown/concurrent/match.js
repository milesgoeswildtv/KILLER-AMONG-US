import { applyLobbyAction, commandPlayer, drawRoles, findPlayer, matchEnvelope, publicSeat, requireRule } from '../../lobby.js';
import { randomInt } from '../../random.js';
import { canAct, downed, recover, standing, startingHealth, revivable } from '../health.js';
import { bearing, canSee, visionFor } from '../visibility.js';
import { EGRESS, ENTRANCES, GATES, OBJECTIVES, paths, pickSpawns } from './geometry.js';
import { discover, setupIntelligence, siteLabels } from './intelligence.js';
import { held, inventoryView, lootSites, owns, releaseItem, setupLoot, takeItem } from './items.js';
import { applyHealing, canMark, placeMarker, signature, signatureTargets } from './signatures.js';
import { activeStatuses, interactionCost, privateHud } from './hud.js';
import { ITEM_LABELS, RESOURCE_LOCKDOWN } from './config.js';
import { at, circuit, clearAbandoned, exitEligible, generatorArea, extractionArea, fullPower, online, protectedStation, roomOpen } from './network.js';
import { beginLockdown, beginManual, cancelManual, canEnter, finish, maxMP, nextRefresh, refresh, revive, shutdownAt, startingGates, updatePower } from './lifecycle.js';

const roomNames = { vault: 'NW generator', high: 'NE generator', workshop: 'SW generator', back: 'SE generator',
  after: 'Afterhours', kitchen: 'Kitchen', control: 'Control Room', office: 'Back Office' };

function start(state, player, config, board, now, equipped, random) {
  requireRule(state.phase === 'lobby' && player.subject === state.host, 'Only the host can start the match.', 403);
  requireRule(state.players.length === config.seats && state.players.every(seat => seat.ready), 'All six players must be ready.');
  const deals = drawRoles(state, config, random, equipped, 'Survivor');
  const spawns = pickSpawns(random, config.seats, config.spawnSeparation, board, config.map.starts);
  state.players.forEach((seat, index) => Object.assign(seat, deals[index], startingHealth(config), {
    floor: 'L0', position: spawns[index], facing: 'N', intelligence: [], stepSerial: 0, trace: [],
    trapsLeft: config.trap.quantity, submitted: false, radioSince: 1, lastRadio: null, distress: [], observations: [],
  }));
  Object.assign(state, {
    epoch: state.epoch + 1, matchId: crypto.randomUUID(), phase: 'playing', lockdown: 'pre', cycle: 0,
    startedAt: now, deadline: now + config.absoluteMs, firstFullPowerAt: null, shutdown: false,
    closedOnShutdown: config.closedOnShutdown, submissions: {}, gates: startingGates(), kills: [],
    generators: Object.fromEntries(Object.keys(config.stationTiles).map(id => [id,
      { progress: 0, required: config.generatorCost, sabotaged: false }])),
    exits: { A: { progress: 0, open: false }, B: { progress: 0, open: false } }, traps: [],
    notes: [], radio: { next: 1, messages: [] },
  });
  refresh(state, config);
  setupLoot(state, config, random, board);
  setupIntelligence(state, config, random);
}

function adjacent(state, player, tile, board) {
  return tile === player.position || board.neighbors(state, player.floor, player.position, room => roomOpen(state, room)).includes(tile);
}
const mapForSight = (state, player, board) => ({ neighbors: tile =>
  board.neighbors(state, player.floor, tile, room => roomOpen(state, room), { sight: true }) });
const floorSight = (state, player, floor, tile, board, config) => player.floor === floor &&
  canSee(state, player, tile, mapForSight(state, player, board), config);
const nearSite = (state, player, site, board) => player.floor === site.floor && adjacent(state, player, site.tile, board);
const grant = (player, value, message) => {
  requireRule(player[value] > 0, message);
  player[value]--;
};
const general = player => grant(player, 'ap', 'No general AP remains this cycle.');
function restricted(player) {
  requireRule(player.role === 'Killer', 'This interaction is unavailable.', 403);
  grant(player, 'kap', 'No restricted AP remains this cycle.');
}
function spendItem(player, config, kind) {
  const cost = config.itemCost[kind];
  requireRule(player.ap >= cost, 'Not enough general AP.');
  player.ap -= cost;
}

function legalRoutes(state, player, config, board) {
  if (!canAct(player) || player.manual || player.resting || player.mp < 1 || (downed(player) && player.yelled)) return new Map();
  return paths(player.position, player.mp, tile => board.neighbors(state, player.floor,
    tile, room => roomOpen(state, room)));
}

function transitions(state, player) {
  if (player.floor === 'B1') return (state.shutdown ? [EGRESS] : [...ENTRANCES, EGRESS])
    .filter(point => point.lower === player.position);
  if (!circuit(state, 'control') || state.shutdown) return [];
  return ENTRANCES.filter(point => point.upper === player.position);
}
const nearbyGate = (player, id) => player.floor === 'B1' &&
  GATES.find(gate => gate.id === id && gate.switches.includes(player.position));

function resolveSubmission(state, config, now) {
  const survivorSubmissions = Object.entries(state.submissions).filter(([id]) => state.players
    .some(player => player.id === id && player.role === 'Survivor')).map(([, result]) => result.correct);
  if (survivorSubmissions.filter(Boolean).length >= config.identificationMajority) beginLockdown(state, 'survivor', now, config);
  else if (survivorSubmissions.filter(correct => !correct).length >= config.identificationMajority) {
    beginLockdown(state, 'killer', now, config);
  }
}

function signatureReach(state, player, board, config) {
  return target => target === player || target.floor === player.floor && adjacent(state, player, target.position, board) &&
    floorSight(state, player, target.floor, target.position, board, config);
}

function handle(state, player, command, config, board, now) {
  const { action, target } = command;
  const room = board.roomAt(player.floor, player.position);
  const item = held(state, player).find(entry => entry.id === command.item);
  const gate = nearbyGate(player, target) && state.gates[target];
  const exit = Object.hasOwn(state.exits, target) && state.exits[target];
  const generator = Object.hasOwn(state.generators, target) && state.generators[target];
  const profile = state.players.find(seat => seat.id === target);
  switch (action) {
    case 'transition': {
      const point = transitions(state, player).find(entry => entry.id === target);
      requireRule(point && player.mp >= config.transitionMP, 'Access is sealed or requires more MP.');
      const floor = player.floor === 'L0' ? 'B1' : 'L0';
      if (floor === 'L0') requireRule(roomOpen(state, board.roomAt(floor, point.upper)) &&
        canEnter(state, board, config, { ...player, floor, position: '' }, point.upper), 'The upper landing is unavailable.');
      player.floor = floor;
      player.position = floor === 'L0' ? point.upper : point.lower;
      player.mp -= config.transitionMP;
      player.spentMovement = true;
      player.route = null;
      player.trace = [];
      player.feedback = floor === 'B1' ? 'Entered the Underbelly.' : 'Returned to Full Tilt HQ.';
      break;
    }
    case 'gate': {
      requireRule(gate && !state.shutdown && ['open', 'closed'].includes(gate.state), 'Choose a stationary gate at its switch.');
      general(player);
      gate.state = gate.state === 'open' ? 'closing' : 'opening';
      Object.assign(gate, { since: now, until: now + config.gateMs });
      player.feedback = 'Mechanical gate cycling.';
      break;
    }
    case 'manual':
      requireRule(gate?.state === 'closed' && !state.shutdown && player.ap > 0, 'The emergency release requires a closed gate and one general AP.');
      player.route = null;
      beginManual(state, player, gate, now, config.manualMs, 1);
      player.feedback = 'Hold position to release the gate. You can cancel.';
      break;
    case 'signature':
      applyHealing(state, player, target, config, signatureReach(state, player, board, config));
      break;
    case 'marker':
      placeMarker(state, player, config);
      break;
    case 'generator':
      requireRule(generator && !online(generator) && generatorArea(player, target, board) &&
        at(player, 'L0', config.stationTiles[target]), 'Reach an unfinished generator.');
      general(player);
      generator.progress++;
      generator.sabotaged = false;
      updatePower(state, now);
      player.feedback = online(generator) ? 'Generator online.' : 'Generator contribution committed.';
      break;
    case 'sabotage':
      requireRule(generator && online(generator) && !protectedStation(state, target) &&
        generatorArea(player, target, board) && at(player, 'L0', config.stationTiles[target]), 'No eligible isolated generator.');
      restricted(player);
      generator.progress = 0;
      generator.sabotaged = true;
      player.feedback = 'Isolated generator sabotaged.';
      break;
    case 'intel': {
      const record = state.intelligence[room];
      const tile = OBJECTIVES.intelligence[room]?.[target];
      requireRule(record && roomOpen(state, room) && Number.isInteger(target) && target >= 0 &&
        target < config.identificationLocations && tile && adjacent(state, player, tile, board), 'Reach an intelligence search point.');
      general(player);
      player.feedback = discover(state, record, room, target, board) ? 'Local intelligence recovered.' : 'No intelligence at this location.';
      break;
    }
    case 'submit':
      requireRule(state.lockdown === 'pre' && !player.submitted && room === 'office' && roomOpen(state, room) &&
        at(player, 'L0', config.terminalTile) && profile, 'Identification is unavailable.');
      general(player);
      player.submitted = true;
      state.submissions[player.id] = { suspect: target, correct: player.role === 'Survivor' && profile.role === 'Killer' };
      player.feedback = 'SUBMISSION RECEIVED.';
      resolveSubmission(state, config, now);
      break;
    case 'extract':
    case 'escape':
      requireRule(exit && exitEligible(state, target) && extractionArea(player, target, config, board) &&
        at(player, 'L0', config.exitTiles[target], action === 'escape' ? 0 : 1), 'Reach an eligible escape point.');
      if (action === 'extract') {
        requireRule(!exit.open, 'This exit is already open.');
        general(player);
        exit.progress++;
        exit.open = exit.progress >= config.extractionCost;
        player.feedback = exit.open ? 'Exit opened.' : 'Extraction contribution committed.';
      } else {
        requireRule(exit.open, 'This exit is still closed.');
        player.escaped = true;
        player.route = player.manual = null;
        player.mp = player.ap = player.kap = 0;
        for (const entry of held(state, player)) releaseItem(state, player, entry, 'removed');
        player.feedback = 'You escaped Full Tilt HQ.';
      }
      break;
    case 'trap':
      requireRule(player.role === 'Killer' && player.trapsLeft > 0 && state.traps.length < config.trap.maxActive &&
        !Object.values(config.exitTiles).some(tile => at(player, 'L0', tile, 0)) &&
        !state.traps.some(trap => trap.floor === player.floor && trap.tile === player.position),
      'A trap cannot be placed here.');
      restricted(player);
      player.trapsLeft--;
      state.traps.push({ floor: player.floor, tile: player.position });
      player.feedback = 'Trap placed.';
      break;
    case 'search': {
      const site = lootSites.find(entry => entry.id === target);
      const record = site && state.containers[site.id];
      requireRule(record && !record.searched && nearSite(state, player, site, board), 'Reach an unsearched container.');
      general(player);
      record.searched = true;
      const found = state.items[record.item];
      if (!found) player.feedback = 'The container was empty.';
      else {
        Object.assign(found, { status: 'discovered', floor: site.floor, tile: site.tile });
        if (held(state, player).length < config.inventoryCapacity) takeItem(state, player, found, config);
        player.feedback = `Found ${ITEM_LABELS[found.type]}.`;
      }
      break;
    }
    case 'pickup': {
      const available = Object.hasOwn(state.items, target) && state.items[target];
      requireRule(available && ['dropped', 'discovered'].includes(available.status) &&
        nearSite(state, player, available, board), 'The item is no longer available nearby.');
      takeItem(state, player, available, config);
      player.feedback = `Picked up ${ITEM_LABELS[available.type]}.`;
      break;
    }
    case 'drop':
      requireRule(item, 'You do not own that item.');
      releaseItem(state, player, item, 'dropped');
      break;
    case 'use':
      requireRule(item, 'You do not own that item.');
      if (item.type === 'tiltJuice') {
        spendItem(player, config, item.type);
        const restored = maxMP(state, player, config) - player.mp;
        player.mp += restored;
        releaseItem(state, player, item, 'consumed');
        player.feedback = `Tilt Juice restored ${restored} MP. Resource refresh is unchanged.`;
      } else if (item.type === 'flashlight') {
        spendItem(player, config, item.type);
        player.flashlight = !player.flashlight;
      } else if (item.type === 'healthPack') {
        const patient = target ? profile : player;
        requireRule(patient && canAct(patient) && patient.hp < config.hp && patient.floor === player.floor &&
          adjacent(state, player, patient.position, board) &&
          (patient === player || floorSight(state, player, patient.floor, patient.position, board, config)), 'Reach an eligible injured player.');
        spendItem(player, config, item.type);
        recover(patient, Math.min(config.hp, patient.hp + config.healthRestored));
        patient.downUntil = null;
        patient.downedByTrap = false;
        releaseItem(state, player, item, 'consumed');
        patient.feedback = 'Health restored.';
      } else if (item.type === 'lockpick') {
        requireRule(gate?.state === 'closed' && !state.shutdown, 'A Lockpick works only on an eligible gate.');
        spendItem(player, config, item.type);
        releaseItem(state, player, item, 'consumed');
        player.route = null;
        beginManual(state, player, gate, now, config.lockpickMs, 0);
      } else requireRule(false, 'Use the item from its contextual action.');
      break;
    case 'revive':
      requireRule(player.role === 'Survivor' && item?.type === 'healthPack' && profile?.role === 'Survivor' &&
        revivable(profile) && room === 'after' && roomOpen(state, room) &&
        roomCountForRevival(state, board, config), 'Revival requires a usable Health Pack and operational Afterhours with room.');
      spendItem(player, config, item.type);
      releaseItem(state, player, item, 'consumed');
      revive(state, profile, player, config);
      break;
    case 'radio': {
      const text = typeof command.text === 'string' && command.text.trim();
      requireRule(owns(state, player, 'walkie') && text && text.length <= config.radio.length &&
        (player.lastRadio === null || now - player.lastRadio >= config.radio.cooldownMs), 'A Walkie and a valid radio message are required.');
      player.lastRadio = now;
      state.radio.messages.push({ id: state.radio.next++, name: player.character, text });
      if (state.radio.messages.length > config.radio.keep) state.radio.messages.shift();
      break;
    }
    case 'note': {
      const text = typeof command.text === 'string' && command.text.trim();
      requireRule(owns(state, player, 'notepad') && text && text.length <= config.note.length &&
        state.notes.filter(note => note.owner === player.id).length < config.note.perWriter, 'An owned Notepad and a valid note are required.');
      spendItem(player, config, 'notepad');
      state.notes.push({ id: crypto.randomUUID(), owner: player.id, floor: player.floor, tile: player.position, text });
      player.feedback = 'Note placed.';
      break;
    }
    default: requireRule(false, 'Unknown interaction.', 400);
  }
}

function roomCountForRevival(state, board, config) {
  return state.players.filter(seat => canAct(seat) && board.roomAt(seat.floor, seat.position) === 'after').length < config.roomMaximum;
}

export function apply(state, subject, command, config, board, now, { equipped, random = randomInt } = {}) {
  const player = commandPlayer(state, subject, command);
  if (applyLobbyAction(state, player, command, config)) return;
  if (command.action === 'start') {
    start(state, player, config, board, now, equipped, random);
    player.seq++;
    return;
  }
  requireRule(state.phase === 'playing' && canAct(player), 'You cannot act in this match state.');
  requireRule(!player.manual || ['cancel', 'radio'].includes(command.action), 'You must remain stationary during the release.');
  requireRule(!player.resting || ['radio', 'face', 'drop', 'pickup', 'use'].includes(command.action),
    'You must remain at rest until the next resource refresh.');
  if (['radio', 'note'].includes(command.action)) {
    requireRule(!activeStatuses(player, now).some(effect => effect.id === 'silenced'), 'Communications are blocked.');
  }
  player.feedback = null;
  if (command.action === 'move') {
    const route = legalRoutes(state, player, config, board).get(command.target);
    requireRule(route, 'Choose a reachable tile within your remaining MP.');
    player.route = { tiles: route, nextAt: now + config.stepMs };
  } else if (command.action === 'stop') player.route = null;
  else if (command.action === 'cancel') {
    requireRule(player.manual, 'There is no stationary interaction to cancel.');
    cancelManual(state, player);
    player.feedback = 'Emergency release cancelled.';
  } else if (command.action === 'face') {
    requireRule(['N', 'E', 'S', 'W'].includes(command.target), 'Choose a valid direction.');
    player.facing = command.target;
  } else if (command.action === 'yell') {
    requireRule(downed(player) && !player.crawled && !player.route && !player.yelled, 'You cannot yell after crawling or yelling this cycle.');
    general(player);
    player.yelled = true;
    const area = paths(player.position, config.distressRange,
      tile => board.neighbors(state, player.floor, tile, room => roomOpen(state, room)));
    for (const seat of state.players) if (seat !== player && canAct(seat) && seat.floor === player.floor &&
      (seat.position === player.position || area.has(seat.position))) {
      seat.distress = [{ direction: bearing(seat.position, player.position), until: now + 15_000 }];
    }
    player.feedback = 'You called for help.';
  } else {
    requireRule(standing(player) || command.action === 'radio', 'This interaction requires you to be standing.');
    handle(state, player, command, config, board, now);
  }
  if (['gate', 'manual', 'generator', 'sabotage', 'intel', 'extract', 'trap', 'search', 'signature', 'marker'].includes(command.action)) {
    player.gesture = { tile: player.position, until: now + 1000 };
  }
  clearAbandoned(state, config, board);
  finish(state, now, config);
  player.seq++;
}

function contextual(state, player, config, board) {
  const result = [];
  const inventory = held(state, player);
  const offer = (action, label, target, item) => result.push({
    action, label, target, ...(item && { item }),
    cost: interactionCost(action, item && inventory.find(entry => entry.id === item), player, config),
  });
  if (player.manual) {
    offer('cancel', 'Cancel emergency release');
    return result;
  }
  if (player.route) offer('stop', 'Stop moving');
  if (downed(player)) {
    if (player.ap && !player.crawled && !player.yelled && !player.route) offer('yell', 'Yell for help');
    return result;
  }
  const room = board.roomAt(player.floor, player.position);
  for (const recipient of signatureTargets(state, player, config, signatureReach(state, player, board, config))) {
    offer('signature', `${signature(player).signature.name} · ${recipient.character}`, recipient.id);
  }
  if (player.ap && canMark(state, player, config)) offer('marker', signature(player).signature.name);
  for (const point of transitions(state, player)) if (player.mp >= config.transitionMP) {
    offer('transition', player.floor === 'L0' ? 'Enter the Underbelly' : 'Climb to Full Tilt HQ', point.id);
  }
  for (const entry of inventory) {
    offer('drop', `Drop ${ITEM_LABELS[entry.type]}`, undefined, entry.id);
    if (entry.type === 'tiltJuice') offer('use', 'Drink Tilt Juice', undefined, entry.id);
    if (entry.type === 'flashlight') offer('use', player.flashlight ? 'Turn off Flashlight' : 'Turn on Flashlight', undefined, entry.id);
    if (entry.type === 'healthPack' && player.ap >= config.itemCost.healthPack) {
      for (const target of state.players) if (canAct(target) && target.hp < config.hp && target.floor === player.floor &&
        adjacent(state, player, target.position, board) && floorSight(state, player, target.floor, target.position, board, config)) {
        offer('use', `Heal ${target === player ? 'yourself' : target.character}`, target.id, entry.id);
      }
      if (room === 'after' && roomOpen(state, room) && player.role === 'Survivor' && roomCountForRevival(state, board, config)) {
        for (const target of state.players.filter(seat => revivable(seat) && seat.role === 'Survivor')) {
          offer('revive', `Revive ${target.character}`, target.id, entry.id);
        }
      }
    }
  }
  if (player.resting) return result;
  if (player.flashlight) for (const heading of ['N', 'E', 'S', 'W']) offer('face', `Aim Flashlight ${heading}`, heading);
  for (const { id } of GATES) if (nearbyGate(player, id) && !state.shutdown) {
    const gate = state.gates[id];
    if (player.ap && ['open', 'closed'].includes(gate.state)) offer('gate', gate.state === 'open' ? 'Close gate' : 'Open gate', id);
    if (gate.state === 'closed') {
      if (player.ap) offer('manual', 'Hold emergency release', id);
      const pick = inventory.find(entry => entry.type === 'lockpick');
      if (pick) offer('use', 'Release with Lockpick', id, pick.id);
    }
  }
  if (player.ap) {
    for (const site of lootSites) if (state.containers[site.id] && !state.containers[site.id].searched &&
      nearSite(state, player, site, board)) offer('search', `Search ${site.label}`, site.id);
    if (state.generators[room] && !online(state.generators[room]) && at(player, 'L0', config.stationTiles[room])) {
      offer('generator', `Contribute to ${roomNames[room]}`, room);
    }
    const record = state.intelligence[room];
    if (record && !record.found && roomOpen(state, room)) {
      OBJECTIVES.intelligence[room].slice(0, config.identificationLocations).forEach((tile, index) => {
        if (!record.exhausted.includes(index) && adjacent(state, player, tile, board)) {
          offer('intel', `Inspect ${siteLabels[room][index]}`, index);
        }
      });
    }
    if (room === 'office' && roomOpen(state, room) && at(player, 'L0', config.terminalTile) &&
      !player.submitted && state.lockdown === 'pre') {
      for (const suspect of state.players) offer('submit', `Submit ${suspect.character}`, suspect.id);
    }
  }
  for (const entry of Object.values(state.items)) if (['discovered', 'dropped'].includes(entry.status) &&
    nearSite(state, player, entry, board) && inventory.length < config.inventoryCapacity) offer('pickup', `Pick up ${ITEM_LABELS[entry.type]}`, entry.id);
  for (const [id, exit] of Object.entries(state.exits)) if (exitEligible(state, id) &&
    extractionArea(player, id, config, board)) {
    if (exit.open && at(player, 'L0', config.exitTiles[id], 0)) offer('escape', `Escape through ${id}`, id);
    if (!exit.open && player.ap && at(player, 'L0', config.exitTiles[id])) offer('extract', `Contribute to Escape ${id}`, id);
  }
  if (player.role === 'Killer' && player.kap) {
    if (player.trapsLeft && state.traps.length < config.trap.maxActive &&
      !Object.values(config.exitTiles).some(tile => at(player, 'L0', tile, 0)) &&
      !state.traps.some(trap => trap.floor === player.floor && trap.tile === player.position)) offer('trap', 'Place trap');
    if (state.generators[room] && online(state.generators[room]) && !protectedStation(state, room) &&
      at(player, 'L0', config.stationTiles[room])) offer('sabotage', `Sabotage ${roomNames[room]}`, room);
  }
  return result;
}

export function view(state, identity, config, board, now = Date.now()) {
  const player = findPlayer(state, identity.subject);
  requireRule(player, 'Join this lobby first.', 403);
  const observing = state.phase === 'playing' && canAct(player);
  const sees = (floor, tile) => observing && floorSight(state, player, floor, tile, board, config);
  const seats = state.players.map(seat => ({
    ...publicSeat(state, seat),
    ...(state.lockdown && state.lockdown !== 'pre' && seat.role === 'Killer' && { role: 'Killer' }),
    ...((seat === player && player.position || canAct(seat) && sees(seat.floor, seat.position)) &&
      { position: seat.position, piece: seat.piece, downed: downed(seat),
        ...(seat.gesture?.tile === seat.position && seat.gesture.until > now && { interacting: true }) }),
  }));
  const data = { ...matchEnvelope(state, player, config, seats), mode: 'lockdown', rulesVersion: 3, bots: config.bots, capacity: config.seats };
  if (state.phase === 'lobby') return data;
  const interactions = observing ? contextual(state, player, config, board) : [];
  const hud = privateHud(state, player, config, board, interactions, observing, now);
  const silenced = hud.effects.some(effect => effect.id === 'silenced');
  const hasRadio = observing && owns(state, player, 'walkie') && !silenced;
  const hasNotes = observing && owns(state, player, 'notepad');
  const nearest = observing ? (player.floor === 'L0' ?
    (!state.shutdown && circuit(state, 'control') ? ENTRANCES : []) :
    state.shutdown ? [EGRESS] : [...ENTRANCES, EGRESS]) : [];
  const access = nearest.map(point => player.floor === 'L0' ? point.upper : point.lower)
    .filter(tile => sees(player.floor, tile)).map(tile => ({ tile, label: player.floor === 'L0' ?
      'Underbelly access' : state.shutdown ? 'Emergency egress' : 'Access ladder' }));
  const localFixtures = observing ? lootSites.filter(site => site.floor === player.floor && state.containers[site.id] &&
    adjacent(state, player, site.tile, board)).map(site => ({
    tile: site.tile, label: site.label, searched: state.containers[site.id].searched,
  })) : [];
  const currentRoom = board.roomAt(player.floor, player.position);
  if (observing && Object.hasOwn(config.stationTiles, currentRoom)) {
    localFixtures.push({ tile: config.stationTiles[currentRoom], label: roomNames[currentRoom] });
  }
  if (observing && currentRoom === 'office' && state.lockdown === 'pre' && roomOpen(state, currentRoom)) {
    localFixtures.push({ tile: config.terminalTile, label: 'Identification terminal' });
  }
  return { ...data, map: board.mapFor(player.floor), routing: 'all', status: state.lockdown,
    ...(state.lockdown !== 'pre' && { revealedKiller: state.players.find(seat => seat.role === 'Killer').id }),
    clock: { now, startedAt: state.startedAt, refreshAt: nextRefresh(state, config), cycle: state.cycle,
      shutdownAt: shutdownAt(state, config), absoluteAt: state.startedAt + config.absoluteMs,
      naturalAt: state.startedAt + config.naturalMs,
      ...(state.lockdown === 'pre' && state.firstFullPowerAt !== null && { graceAt: Math.min(state.startedAt + config.naturalMs, state.firstFullPowerAt + config.graceMs) }), ...(state.lockdown !== 'pre' && { lockoutAt: state.deadline }) },
    shutdown: state.shutdown, finishReason: state.finishReason, finishedAt: state.finishedAt,
    ...(player.floor === 'B1' && { undergroundLighting: !observing || !circuit(state, 'control') ?
      'blackout' : state.shutdown ? 'emergency' : 'powered' }),
    markers: [...access, ...localFixtures, ...(observing && player.floor === 'L0' ? Object.entries(config.exitTiles)
      .filter(([id]) => exitEligible(state, id)).map(([id, tile]) => ({ tile, label: `Escape ${id}` })) : [])],
    lights: { powered: Object.keys(state.generators).filter(id => online(state.generators[id])) },
    doorStates: Object.fromEntries(Object.keys(config.map.rooms).map(room => [room, roomOpen(state, room)])),
    gates: observing && player.floor === 'B1' ? GATES.filter(gate => gate.switches.some(tile => sees('B1', tile) ||
      at(player, 'B1', tile, 1))).map(gate => ({ ...gate, ...state.gates[gate.id] })) : [],
    generators: Object.fromEntries(Object.entries(state.generators).map(([id, generator]) => [id, {
      progress: generator.progress, required: generator.required, state: online(generator) ?
        (protectedStation(state, id) ? 'protected' : 'online') :
        generator.progress ? 'activating' : generator.sabotaged ? 'sabotaged' : 'offline',
    }])),
    exits: Object.fromEntries(Object.entries(state.exits).filter(([id]) => id === 'A' || exitEligible(state, id))
      .map(([id, exit]) => [id, { ...exit, eligible: exitEligible(state, id), required: config.extractionCost }])),
    me: { ...data.me,
      ...(observing && state.shutdown && player.floor === 'B1' && { evacuation: {
        tile: EGRESS.lower, direction: bearing(player.position, EGRESS.lower),
      } }), character: player.character, floor: player.floor, role: player.role, position: player.position, hp: player.hp, maxHP: config.hp,
      dead: player.dead, downed: downed(player), escaped: player.escaped, downUntil: player.downUntil,
      status: player.dead ? 'dead' : player.escaped ? 'escaped' : downed(player) ? 'downed' : 'active',
      resources: { mp: player.mp, maxMP: downed(player) ? config.downedMovement : maxMP(state, player, config),
        ap: player.ap, ...(player.role === 'Killer' && { restricted: player.kap }) },
      ...(player.role === 'Killer' && { killerAbilityAvailable: state.lockdown !== 'pre',
        traps: observing ? state.traps.filter(trap => trap.floor === player.floor).map(trap => trap.tile) : [] }),
      moving: Boolean(player.route), trace: observing ? player.trace : [], vision: observing ? visionFor(player, config) : { kind: 'none', reach: 0 },
      destinations: observing ? Object.fromEntries([...legalRoutes(state, player, config, board)]
        .map(([tile, route]) => [tile, route.length])) : {},
      interactions, hud,
      inventory: observing ? inventoryView(state, player) : [], inventoryCapacity: config.inventoryCapacity,
      intelligence: player.intelligence, observations: observing ? player.observations : [],
      className: signature(player)?.title, submitted: player.submitted, feedback: player.feedback,
      distress: observing ? player.distress.filter(alert => alert.until > now).map(({ direction }) => ({ direction })) : [],
      ...(hasRadio && { radio: state.radio.messages.filter(message => message.id >= player.radioSince) }),
      noteCost: interactionCost('note', null, player, config),
      canWriteNote: !silenced && hasNotes && standing(player) && player.ap >= config.itemCost.notepad,
      notes: observing && !silenced ? state.notes.filter(note => sees(note.floor, note.tile) && at(player, note.floor, note.tile, config.note.range))
        .map(({ id, text }) => ({ id, text })) : [],
    },
  };
}

export const concurrentConfig = RESOURCE_LOCKDOWN;

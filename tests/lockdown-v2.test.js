import assert from 'node:assert/strict';
import test from 'node:test';
import { makeBoard } from '../server/board.js';
import { advanceLockdown, lockdownAlarmAt } from '../server/lockdown/bots.js';
import { createMatch, joinMatch } from '../server/lobby.js';
import { LOCKDOWN_V2 as config, STATIONS } from '../server/lockdown/config.js';
import { advanceLockdownClock, applyLockdownAction, viewLockdown } from '../server/lockdown/match.js';
import { advanceOperations, createOperations, createPower, leaveOperation, restoreStation, sabotageStation,
  startOperation, stationRestored, stationSecured } from '../server/lockdown/power.js';
import { allocateContainers, containerSites } from '../server/lockdown/containers.js';
import { classRegistry, presentClass } from '../server/lockdown/classes.js';
import { detectMarkers } from '../server/lockdown/remnant.js';
import { regionAt } from '../server/lockdown/ceremony.js';

const board = makeBoard(config.map);

function createGame() {
  const identities = Array.from({ length: 6 }, (_, i) => ({ subject: 'seat-' + i, name: 'Player ' + i }));
  const state = createMatch('ABCDEF', identities[0]);
  let time = 0;
  const act = (seat, action, fields = {}) => {
    const player = state.players[seat];
    const command = { epoch: state.epoch, seq: player.seq, action, ...fields };
    applyLockdownAction(state, player.subject, command, config, board, ++time, { random: n => n - 1, die: () => 6 });
  };
  identities.slice(1).forEach(identity => joinMatch(state, identity));
  identities.forEach((_, seat) => act(seat, 'ready', { ready: true }));
  act(0, 'start');
  const view = seat => viewLockdown(state, identities[seat], config, board);
  const reach = index => { while (state.turn !== index) act(state.turn, 'end'); };
  return { state, act, view, reach };
}

test('split movement retains the single ordinary action and never grants more than one D6', () => {
  const { state, act, view } = createGame();
  state.players[0].position = '12,2';
  act(0, 'roll');
  act(0, 'move', { to: '11,2' });
  assert.equal(view(0).me.remaining, 5);
  act(0, 'room', { option: 'searchContainer', target: 'corridor-1' });
  assert.equal(view(0).me.remaining, 5);
  act(0, 'move', { to: '11,5' });
  assert.equal(view(0).me.remaining, 2);
  assert.throws(() => act(0, 'roll'), /cannot roll/);
  assert.throws(() => act(0, 'room', { option: 'searchContainer', target: 'corridor-2' }), /unavailable/);
  assert.throws(() => act(0, 'move', { to: '11,8' }), /legal destination/);
  act(0, 'end');
  assert.equal(view(1).me.remaining, null);
});

test('all station combinations lock exactly their adjacent pairs against sabotage', () => {
  const pairs = [['vault','high'], ['vault','workshop'], ['high','back'], ['workshop','back']];
  const stations = Object.keys(STATIONS);
  for (let mask = 0; mask < 16; mask++) {
    const restored = stations.filter((_, i) => mask & (1 << i));
    for (const room of stations) {
      const power = createPower();
      restored.forEach(station => restoreStation(power, station));
      const secured = pairs.some(pair => pair.includes(room) && pair.every(station => restored.includes(station)));
      assert.equal(stationSecured(power, room), secured);
      assert.equal(sabotageStation(power, room), restored.includes(room) && !secured);
    }
  }
});

test('cycle begins at zero, mixed participation never credits a late join, and handoff needs a whole cycle', () => {
  const state = { power: createPower(), operations: createOperations() };
  const operation = state.operations.vault;
  startOperation(operation, 'a', config.generator);
  assert.equal(operation.progress, 0);
  advanceOperations(state, 'b', config.generator);
  assert.equal(operation.progress, 0);
  startOperation(operation, 'b', config.generator);
  advanceOperations(state, 'a', config.generator);
  assert.equal(operation.progress, 2);
  advanceOperations(state, 'a', config.generator);
  assert.equal(operation.progress, 5);
  startOperation(operation, 'c', config.generator);
  leaveOperation(operation, 'a');
  advanceOperations(state, 'b', config.generator);
  assert.equal(operation.progress, 5);
  leaveOperation(operation, 'b');
  leaveOperation(operation, 'c');
  assert.equal(operation.progress, 0);
  assert.equal(operation.cycle, null);
  assert.equal(stationRestored(state.power, 'vault'), false);
});

test('an active operator works until their own third full cycle, including across a reconnect view', () => {
  const { state, act, view, reach } = createGame();
  state.players[0].position = '3,3';
  act(0, 'room', { option: 'operateGenerator' });
  assert.equal(view(0).me.generator.progress, 0);
  assert.equal(view(1).me.generator, null);
  assert.throws(() => act(0, 'roll'), /cannot roll/);
  for (const units of [2, 4, 0]) {
    act(0, 'end');
    reach(0);
    assert.equal(view(0).me.generator.progress, units);
  }
  assert.equal(view(0).me.generator.working, false);
  assert.equal(view(1).power.quadrants.NW, true);
});

test('room capacity rejects blind fourth entry without publishing hidden occupants', () => {
  const { state, act, view } = createGame();
  state.players[0].position = '8,4';
  Object.assign(state.players[0], { flashlight: true, facing: 'E' });
  for (const [seat, tile] of [[1, '5,4'], [2, '3,4'], [5, '2,4']]) state.players[seat].position = tile;
  act(0, 'roll');
  assert.ok(view(0).me.routes['7,4']);
  assert.ok(!view(0).players[1].position && !view(0).players[5].position);
  assert.throws(() => act(0, 'move', { to: '7,4' }), /legal destination/);
  assert.equal(view(0).me.remaining, 6);
  state.players[1].position = '9,4';
  act(0, 'move', { to: '7,4' });
  assert.equal(view(0).me.position, '7,4');
});

test('only direct witnesses learn the identity behind generator sabotage', () => {
  const { state, act, view, reach } = createGame();
  state.players[5].position = '33,3';
  state.players[1].position = '33,2';
  restoreStation(state.power, 'high');
  reach(5);
  act(5, 'room', { option: 'sabotageGenerator' });
  assert.equal(view(0).power.quadrants.NE, false);
  assert.deepEqual(view(0).me.observations, []);
  assert.deepEqual(view(1).me.observations.map(o => [o.kind, o.player]), [['sabotage', state.players[5].id]]);
  assert.ok(view(1).players.every(p => !Object.hasOwn(p, 'role')));
});

test('there are exactly 32 legal sites, 13 loot hits, and one hit per peripheral room', () => {
  assert.equal(containerSites.length, 32);
  assert.equal(new Set(containerSites.map(site => site.tile)).size, 32);
  const doorTiles = new Set(Object.values(config.map.doors).flatMap(doors => Object.values(doors).flat())
    .flatMap(([x,y,tx,ty]) => [`${x},${y}`, `${tx},${ty}`, `${2*x-tx},${2*y-ty}`]));
  for (const site of containerSites) {
    assert.ok(board.neighbors(site.tile, 'A', false).length > 0);
    assert.equal(board.roomAt(site.tile) ?? 'corridor', site.room);
    assert.ok(!doorTiles.has(site.tile) && site.tile !== board.anchor(site.room));
  }
  for (const seed of [0, 1, 1002, 2 ** 32 - 1]) {
    const allocation = allocateContainers(seed, config.itemStock);
    assert.deepEqual(allocation, allocateContainers(seed, config.itemStock));
    const hit = {};
    for (const site of containerSites) hit[site.room] = (hit[site.room] ?? 0) + Number(Boolean(allocation[site.id].item));
    assert.deepEqual(Object.values(hit), [1, 1, 1, 1, 1, 1, 1, 1, 5]);
  }
  assert.notDeepEqual(allocateContainers(1, config.itemStock), allocateContainers(2, config.itemStock));
});

test('search needs proximity but no roll, is atomic, and exposes no undiscovered loot', () => {
  const { state, act, view, reach } = createGame();
  state.players[0].position = '3,3';
  state.players[1].position = '3,4';
  const before = view(0);
  assert.ok(before.me.actions.includes('searchContainer'));
  assert.ok(!Object.hasOwn(before, 'lootSeed') && !Object.hasOwn(before, 'containers'));
  assert.ok(before.me.containers.every(site => !Object.hasOwn(site, 'item')));
  assert.throws(() => act(0, 'room', { option: 'searchContainer', target: 'back-1' }), /nearby/);
  assert.equal(state.acted, false);
  act(0, 'room', { option: 'searchContainer', target: 'vault-1' });
  assert.equal(view(1).me.containers.find(site => site.id === 'vault-1').searched, true);
  reach(1);
  assert.throws(() => act(1, 'room', { option: 'searchContainer', target: 'vault-1' }), /unavailable|nearby/);
  assert.equal(state.containers['vault-1'].item, null);
});

test('sealed guesses trigger one synchronized reveal and only correct seats receive a coarse region', () => {
  const { state, act, reach, view } = createGame();
  const [wrong, , , , , killer] = state.players;
  restoreStation(state.power, 'workshop');
  restoreStation(state.power, 'back');
  killer.position = '3,17';
  for (let i = 0; i < 5; i++) {
    reach(i);
    state.players[i].position = '17,31';
    act(i, 'room', { option: 'submitIdentity', target: i === 0 ? killer.id : wrong.id });
    if (i < 4) assert.equal(view(5).me.reveal, null);
  }
  assert.equal(state.phase, 'reveal');
  assert.throws(() => act(4, 'roll'), /not your turn/);
  for (let i = 0; i < 6; i++) {
    const snapshot = view(i);
    assert.equal(snapshot.me.reveal.killer, killer.id);
    assert.deepEqual(Object.keys(snapshot.me.reveal), ['killer', 'region']);
    assert.equal(snapshot.me.reveal.region, i === 0 ? 'Afterhours' : null);
    assert.ok(!Object.hasOwn(snapshot, 'ceremony'));
  }
  const saved = state.ceremony.remaining;
  const deadline = state.deadline;
  assert.equal(advanceLockdownClock(state, config, deadline - 1), false);
  assert.equal(advanceLockdownClock(state, config, deadline), true);
  assert.equal(state.phase, 'turn');
  assert.equal(state.deadline, deadline + saved);
  killer.position = '2,21';
  assert.equal(view(0).me.reveal.region, regionAt('2,21', board));
  assert.equal(Object.hasOwn(view(0).players[5], 'position'), false);
});

test('eleven mapped classes have shared parity and Remnant replacement only alerts its owner', () => {
  assert.equal(Object.keys(classRegistry).length, 11);
  for (const character of Object.keys(classRegistry)) {
    const survivor = presentClass({ character, role: 'Survivor' }, config);
    const killer = presentClass({ character, role: 'Killer' }, config);
    assert.deepEqual(survivor.signature, killer.signature);
    assert.equal(Object.hasOwn(survivor, 'exclusive'), false);
    assert.ok(killer.exclusive);
  }
  const { state, act, reach, view } = createGame();
  const [owner, mover] = state.players;
  owner.character = 'Highsmokezz';
  owner.position = '10,3';
  act(0, 'room', { option: 'setRemnantMarker' });
  assert.throws(() => act(0, 'room', { option: 'setRemnantMarker' }), /unavailable/);
  for (let i = 0; i < 3; i++) {
    act(0, 'end');
    reach(0);
  }
  owner.position = '12,3';
  act(0, 'room', { option: 'setRemnantMarker' });
  assert.equal(owner.remnantMarker, '12,3');
  detectMarkers(state, mover, ['10,3'], board, config);
  assert.equal(owner.remnantMarker, null);
  assert.equal(view(0).me.observations[0].kind, 'remnant');
  assert.deepEqual(view(1).me.observations, []);
  assert.ok(!Object.hasOwn(view(1).players[0], 'remnantMarker'));
});

test('Greatlegs helps without the ordinary action and Squeaky trades an entire turn for healing', () => {
  const { state, act, view, reach } = createGame();
  const [greatlegs, teammate, squeaky] = state.players;
  Object.assign(greatlegs, { character: 'Greatlegs', position: '3,3' });
  Object.assign(teammate, { position: '3,4', hp: 0, downedRemaining: 5, downedAt: 0 });
  assert.deepEqual(view(0).me.signatureTargets, [teammate.id]);
  act(0, 'healingSignature', { target: teammate.id });
  assert.equal(teammate.hp, 1);
  assert.equal(state.acted, false);
  assert.throws(() => act(0, 'healingSignature', { target: teammate.id }), /eligible target/);
  act(0, 'room', { option: 'operateGenerator' });
  reach(2);
  Object.assign(squeaky, { character: 'Squeaky', position: '3,5' });
  assert.deepEqual(view(2).me.signatureTargets, [teammate.id]);
  act(2, 'healingSignature', { target: teammate.id });
  assert.equal(teammate.hp, 2);
  assert.equal(state.turn, 3);
});


test('v2 bots operate generators, respect turn costs, and complete a provisional escape match', () => {
  const { state, view } = createGame();
  state.players.forEach(player => { player.bot = true; });
  for (let turn = 0; turn < 240 && state.phase !== 'finished'; turn++) {
    const now = lockdownAlarmAt(state, config);
    assert.equal(advanceLockdown(state, config, board, now, { random: () => 0, die: () => 6 }), true);
  }
  assert.equal(state.phase, 'finished');
  assert.equal(state.power.restored.length, 4);
  assert.ok(view(0).result.escaped > 0);
});


test('qualified solo, duo, and trio crews need three, two, or one full credited cycles', () => {
  for (const [memberCount, expected] of [[1, 3], [2, 2], [3, 1]]) {
    const state = { power: createPower(), operations: createOperations() };
    const members = Array.from({ length: memberCount }, (_, i) => 'member-' + i);
    const operation = state.operations.vault;
    Object.assign(operation, { operators: members, cycle: { anchor: members[0], started: true, eligible: members } });
    for (let cycle = 1; cycle <= expected; cycle++) {
      advanceOperations(state, members[0], config.generator);
      assert.equal(stationRestored(state.power, 'vault'), cycle === expected);
    }
  }
});

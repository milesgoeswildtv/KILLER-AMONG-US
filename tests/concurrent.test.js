import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMatch, joinMatch } from '../server/lobby.js';
import { apply, concurrentConfig as config, view } from '../server/lockdown/concurrent/match.js';
import { advanceWithBots, botMatchAlarmAt } from '../server/lockdown/concurrent/bots.js';
import { advance, beginLockdown, nextRefresh, updatePower } from '../server/lockdown/concurrent/lifecycle.js';
import { CONCURRENT_MAP as map, concurrentBoard as board, EGRESS, ENTRANCES, GATES, LOCKDOWN_ROOMS,
  OBJECTIVES, paths, UNDERBELLY } from '../server/lockdown/concurrent/geometry.js';
import { circuit, fullPower, protectedStation, roomOpen } from '../server/lockdown/concurrent/network.js';
import { CIRCUITS } from '../server/lockdown/concurrent/config.js';
import { lootSites, held } from '../server/lockdown/concurrent/items.js';

const identities = Array.from({ length: 6 }, (_, i) => ({ subject: 'seat-' + i, name: 'Player ' + i }));
const startTime = 10_000;

function seeded(seed) {
  return limit => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % limit;
  };
}

// Match the Durable Object transaction boundary. Failed commands do not
// commit, but due timers always run before processing the request.
function fixture(seed = 18) {
  let state = createMatch('ABCD23', identities[0]);
  let now = startTime;
  const random = seeded(seed);
  const send = (id, action, input = {}, seq) => {
    const player = state.players.find(seat => seat.subject === id.subject);
    advance(state, config, board, now);
    const staged = structuredClone(state);
    apply(staged, id.subject, { action, ...input, seq: seq ?? player.seq, epoch: state.epoch },
      config, board, now, { random });
    state = staged;
  };
  identities.slice(1).forEach(id => joinMatch(state, id, config.seats));
  assert.throws(() => joinMatch(state, { subject: 'seventh' }, config.seats), /full/);
  identities.forEach(id => send(id, 'ready', { ready: true }));
  send(identities[0], 'start');
  return {
    get now() { return now; }, get state() { return state; },
    get killer() { return state.players.find(player => player.role === 'Killer'); },
    get survivors() { return state.players.filter(player => player.role === 'Survivor'); },
    send, seek(at) { now = at; advance(state, config, board, at); },
    get(id) { return state.players.find(seat => seat.subject === id.subject); },
    project(id) { return view(state, id, config, board, now); },
    put(id, position, floor = 'L0') { Object.assign(this.get(id), { position, floor, route: null, manual: null }); },
    refresh() { this.seek(nextRefresh(state, config)); },
  };
}

function power(f, rooms = Object.keys(OBJECTIVES.generators)) {
  for (const id of rooms) f.state.generators[id].progress = config.generatorCost;
  updatePower(f.state, f.now);
}

test('all six seats activate together and consume MP per server-timed tile', () => {
  const f = fixture();
  assert.equal(new Set(f.state.players.map(player => player.position)).size, 6);
  assert.equal(f.survivors.length, 5);
  const [p,q] = identities;
  const before = f.project(p);
  const next = Object.entries(before.me.destinations).find(([, distance]) => distance === 3)[0];
  const other = Object.entries(f.project(q).me.destinations).find(([, distance]) => distance === 3)[0];
  f.send(p, 'move', { target: next });
  f.send(q, 'move', { target: other });
  f.seek(startTime + config.stepMs);
  assert.equal(f.get(p).mp, 19);
  assert.equal(f.get(q).mp, 19);
  f.send(p, 'stop');
  const stopped = f.get(p).position;
  f.seek(startTime + config.stepMs * 3);
  assert.equal(f.get(p).position, stopped);
  assert.equal(f.get(q).position, other);
  assert.equal(f.get(q).mp, 17);
  assert.equal(f.get(q).ap, 1);
  assert.throws(() => f.send(q, 'move', { target: '999,999' }), /reachable/);
  assert.throws(() => f.send(q, 'roll'), /Unknown/);
  f.get(p).mp = 0;
  f.get(p).ap = 0;
  assert.throws(() => f.send(p, 'move', { target: before.me.position }), /reachable/);
  f.seek(startTime + config.refreshMs - 1);
  assert.equal(f.project(p).me.resources.mp, 0);
  assert.equal(f.project(p).clock.refreshAt, startTime + config.refreshMs);
  f.refresh();
  assert.equal(f.get(p).mp, 20);
  assert.equal(f.get(p).ap, 1);
  assert.equal(f.get(q).mp, 20);
  assert.equal(f.get(f.killer).kap, 1);
});

test('every initial spawn reaches a generator and both floor graphs survive contraction', () => {
  assert.deepEqual([map.width, map.height, map.walkable.length, UNDERBELLY.walkable.length], [49,45,1245,168]);
  const geometryState = { gates: {} };
  const sealed = room => !LOCKDOWN_ROOMS.includes(room);
  for (const point of map.starts) {
    const options = paths(point.join(','), 20, tile => board.neighbors(geometryState, 'L0', tile, sealed));
    assert.ok(Object.values(OBJECTIVES.generators).some(tile => options.has(tile)), point.join(','));
  }
  const expectedRooms = Object.values(map.rooms).reduce((sum, [, , w, h]) => sum + w*h, 0);
  assert.equal(expectedRooms, 255);
  assert.equal(paths(map.walkable[0], 200, tile => board.neighbors(geometryState, 'L0', tile, () => true)).size + 1,
    map.walkable.length);
  assert.equal(paths(map.walkable[0], 200, tile => board.neighbors(geometryState, 'L0', tile, sealed)).size + 1, 1130);
  assert.equal(paths(EGRESS.lower, 200, tile => board.neighbors(geometryState, 'B1', tile, () => true)).size + 1, 168);
  assert.equal(lootSites.filter(site => board.has(site.floor, site.tile)).length, lootSites.length);
  for (let i = 0; i < 100; i++) {
    const f = fixture(i);
    assert.equal(new Set(f.state.players.map(player => player.position)).size, 6);
    assert.ok(f.state.players.every(player => !Object.values(OBJECTIVES.generators).includes(player.position)));
  }
});

test('all sixteen generator combinations enforce cardinal dependencies and standard sabotage protection', () => {
  const f = fixture();
  const keys = Object.keys(OBJECTIVES.generators);
  for (let mask = 0; mask < 16; mask++) {
    const enabled = new Set(keys.filter((id,index) => mask & (1 << index)));
    for (const id of keys) f.state.generators[id].progress = enabled.has(id) ? config.generatorCost : 0;
    for (const [id, required] of Object.entries(CIRCUITS)) {
      assert.equal(circuit(f.state, id), required.every(station => enabled.has(station)));
    }
    assert.equal(fullPower(f.state), mask === 15);
    for (const id of keys) assert.equal(protectedStation(f.state, id),
      Object.values(CIRCUITS).some(pair => pair.includes(id) && pair.every(station => enabled.has(station))));
  }
});

test('generator contributions cost only general AP, reset when abandoned and accept covert Killer cooperation', () => {
  const f = fixture();
  const [a,b] = f.survivors;
  f.put(a, OBJECTIVES.generators.vault);
  f.send(a, 'generator', { target: 'vault' });
  assert.equal(f.state.generators.vault.progress, 1);
  assert.equal(f.get(a).mp, 20);
  assert.equal(f.get(a).ap, 0);
  assert.throws(() => f.send(a, 'generator', { target: 'vault' }), /general AP/);
  const [x,y,tx,ty] = Object.values(map.doors.vault).flat()[0];
  f.put(a, `${x},${y}`);
  f.send(a, 'move', { target: `${tx},${ty}` });
  f.seek(f.now + config.stepMs);
  assert.equal(f.state.generators.vault.progress, 0);
  f.refresh();
  for (const player of [a,b,f.killer]) {
    f.put(player, OBJECTIVES.generators.vault);
    f.send(player, 'generator', { target: 'vault' });
  }
  assert.equal(f.state.generators.vault.progress, 3);
  assert.equal(f.get(f.killer).kap, 1);
  f.send(f.killer, 'sabotage', { target: 'vault' });
  assert.equal(f.state.generators.vault.progress, 0);
  assert.equal(f.get(f.killer).kap, 0);
  power(f, ['vault','high']);
  f.refresh();
  assert.throws(() => f.send(f.killer, 'sabotage', { target: 'vault' }), /isolated/);
  assert.equal(f.get(f.killer).kap, 1);

  const solo = fixture();
  const player = solo.survivors[0];
  solo.put(player, OBJECTIVES.generators.high);
  for (let i = 0; i < 3; i++) {
    if (i) solo.refresh();
    solo.send(player, 'generator', { target: 'high' });
  }
  assert.equal(solo.state.generators.high.progress, config.generatorCost);
});

test('tunnel access, gate warning, cancel, manual release, floor isolation and exit-only shutdown', () => {
  const f = fixture();
  const [a,b] = f.survivors;
  const entry = ENTRANCES[0];
  f.put(a, entry.upper);
  assert.throws(() => f.send(a, 'transition', { target: entry.id }), /sealed/);
  assert.equal(f.project(a).map.layout, 'lockdown-hq');
  power(f, ['vault', 'high']);
  f.send(a, 'transition', { target: entry.id });
  assert.equal(f.get(a).mp, 19);
  assert.equal(f.get(a).floor, 'B1');
  const gate = GATES[0];
  const [from, to] = gate.edges[0];
  f.put(a, from, 'B1');
  f.put(b, to);
  assert.equal(f.project(a).players.find(seat => seat.id === b.id).position, undefined);
  f.send(a, 'gate', { target: gate.id });
  assert.equal(f.state.gates[gate.id].state, 'closing');
  assert.ok(board.neighbors(f.state, 'B1', from, () => true).includes(to));
  f.seek(f.now + config.gateMs);
  assert.equal(f.state.gates[gate.id].state, 'closed');
  assert.ok(!board.neighbors(f.state, 'B1', from, () => true).includes(to));
  f.refresh();
  f.send(a, 'manual', { target: gate.id });
  assert.equal(f.get(a).ap, 1);
  assert.throws(() => f.send(a, 'move', { target: to }), /stationary/);
  f.send(a, 'cancel');
  assert.equal(f.state.gates[gate.id].state, 'closed');
  f.send(a, 'manual', { target: gate.id });
  f.seek(f.now + config.manualMs);
  assert.equal(f.get(a).ap, 0);
  assert.equal(f.state.gates[gate.id].state, 'open');
  power(f);
  f.seek(f.now + config.graceMs);
  assert.equal(f.state.shutdown, true);
  assert.equal(f.state.lockdown, 'killer');
  f.put(a, entry.lower, 'B1');
  assert.throws(() => f.send(a, 'transition', { target: entry.id }), /sealed/);
  f.put(a, EGRESS.lower, 'B1');
  f.send(a, 'transition', { target: EGRESS.id });
  assert.equal(f.get(a).position, EGRESS.upper);
  assert.throws(() => f.send(a, 'transition', { target: EGRESS.id }), /sealed/);
});

test('the pair of dynamic clues has one shared Killer, discovery is local and searches exhaust globally', () => {
  const f = fixture();
  power(f);
  const [a,b,c] = f.survivors;
  const record = f.state.intelligence.after;
  const other = f.state.intelligence.kitchen;
  assert.equal(record.candidates.length, 3);
  assert.equal(other.candidates.length, 3);
  assert.deepEqual(record.candidates.filter(name => other.candidates.includes(name)), [f.killer.character]);
  const secret = record.secret;
  const empty = (secret + 1) % 10;
  f.put(a, OBJECTIVES.intelligence.after[empty]);
  f.send(a, 'intel', { target: empty });
  assert.equal(f.get(a).ap, 0);
  f.refresh();
  assert.throws(() => f.send(a, 'intel', { target: empty }), /exhausted/);
  assert.equal(f.get(a).ap, 1);
  f.put(a, OBJECTIVES.intelligence.after[secret]);
  f.put(b, OBJECTIVES.intelligence.after[secret]);
  f.put(f.killer, OBJECTIVES.intelligence.after[secret]);
  f.send(a, 'intel', { target: secret });
  for (const player of [a,b,f.killer]) assert.equal(f.project(player).me.intelligence.length, 1);
  assert.equal(f.project(c).me.intelligence.length, 0);
  f.put(c, OBJECTIVES.intelligence.after[secret]);
  assert.equal(f.project(c).me.intelligence.length, 0);
  assert.ok(new Set(Array.from({ length: 25 }, (_, i) => fixture(i).state.intelligence.after.secret)).size > 1);
});

test('two wrong Survivor guesses and the Killer cover submission do not block three correct guesses', () => {
  const f = fixture();
  power(f, ['workshop','back']);
  const [a,b,c,d,e] = f.survivors;
  for (const player of [a,b,f.killer]) {
    f.put(player, OBJECTIVES.terminal);
    f.send(player, 'submit', { target: a.id });
    assert.equal(f.project(player).me.feedback, 'SUBMISSION RECEIVED.');
    assert.equal(f.state.lockdown, 'pre');
  }
  assert.throws(() => f.send(a, 'submit', { target: f.killer.id }), /unavailable/);
  f.get(c).mp = 4;
  const schedule = nextRefresh(f.state, config);
  for (const player of [c,d,e]) {
    f.put(player, OBJECTIVES.terminal);
    f.send(player, 'submit', { target: f.killer.id });
  }
  assert.equal(f.state.lockdown, 'survivor');
  assert.equal(f.get(c).mp, 14);
  assert.equal(f.get(c).ap, 0);
  assert.equal(nextRefresh(f.state, config), schedule);
  assert.equal(f.project(a).revealedKiller, f.killer.id);
  assert.equal(f.project(f.killer).me.killerAbilityAvailable, true);
  assert.ok(!('submissions' in f.project(a)));
  assert.throws(() => f.send(b, 'submit', { target: f.killer.id }), /unavailable/);
});

test('wrong majority, grace, two trap eliminations and natural Lockdown resolve once with absolute cap', () => {
  const failed = fixture();
  power(failed, ['workshop', 'back']);
  for (const player of failed.survivors.slice(0,3)) {
    failed.put(player, OBJECTIVES.terminal);
    failed.send(player, 'submit', { target: failed.survivors[0].id });
  }
  assert.equal(failed.state.lockdown, 'killer');
  assert.equal(failed.state.deadline, startTime + config.allowance.killer);
  assert.equal(failed.get(failed.killer).mp, 40);

  const natural = fixture();
  natural.seek(startTime + config.naturalMs - 1);
  assert.equal(natural.state.lockdown, 'pre');
  power(natural);
  natural.seek(startTime + config.naturalMs);
  assert.equal(natural.state.lockdown, 'killer');
  assert.equal(natural.state.deadline, startTime + config.absoluteMs);
  natural.seek(startTime + config.absoluteMs);
  assert.equal(natural.state.phase, 'finished');
  assert.ok(natural.survivors.every(player => player.dead));

  const kills = fixture();
  for (const [i, player] of kills.survivors.slice(0,2).entries()) {
    const cell = i ? '9,12' : '13,12', other = i ? '8,12' : '14,12';
    kills.put(kills.killer, cell);
    kills.get(kills.killer).kap = 1;
    kills.send(kills.killer, 'trap');
    kills.put(player, other);
    kills.get(player).hp = 1;
    kills.send(player, 'move', { target: cell });
    kills.seek(kills.now + config.stepMs);
    assert.equal(kills.get(player).hp, 0);
  }
  kills.seek(kills.now + config.downedMs);
  assert.equal(kills.state.lockdown, 'killer');
  assert.equal(kills.state.kills.length, 2);
  const before = kills.state.deadline;
  beginLockdown(kills.state, 'survivor', kills.now, config);
  assert.equal(kills.state.deadline, before);
});

test('extraction can complete before identification and remains open after the last contributor leaves', () => {
  const f = fixture();
  const [a] = f.survivors;
  f.put(a, OBJECTIVES.exits.A);
  assert.throws(() => f.send(a, 'extract', { target: 'A' }), /eligible/);
  power(f);
  f.send(a, 'extract', { target: 'A' });
  f.send(a, 'move', { target: '24,21' });
  f.seek(f.now + config.stepMs * 4);
  assert.equal(f.state.exits.A.progress, 0);
  f.refresh();
  for (const participant of f.survivors) {
    f.put(participant, OBJECTIVES.exits.A);
    f.send(participant, 'extract', { target: 'A' });
  }
  f.refresh();
  for (const participant of f.survivors.slice(0,2)) f.send(participant, 'extract', { target: 'A' });
  assert.equal(f.state.exits.A.open, true);
  assert.equal(f.state.lockdown, 'pre');
  assert.equal(f.project(a).exits.B, undefined);
  for (const participant of f.survivors) f.send(participant, 'escape', { target: 'A' });
  assert.equal(f.state.phase, 'finished');
  assert.equal(f.state.finishReason, 'resolved');
  assert.ok(f.survivors.every(player => player.escaped));
  assert.throws(() => f.send(a, 'escape', { target: 'A' }), /cannot act/);
});

test('Survivor Escape B requires full power, survives contraction, and shares the seven-AP requirement', () => {
  const f = fixture();
  const [a,b,c] = f.survivors;
  power(f, ['workshop','back']);
  for (const player of [a,b,c]) {
    f.put(player, OBJECTIVES.terminal);
    f.send(player, 'submit', { target: f.killer.id });
  }
  f.put(a, OBJECTIVES.exits.B);
  assert.equal(f.project(a).exits.B, undefined);
  assert.throws(() => f.send(a, 'extract', { target: 'B' }), /eligible/);
  power(f);
  f.seek(f.now + config.graceMs);
  assert.equal(f.state.shutdown, true);
  assert.equal(roomOpen(f.state, 'office'), true);
  assert.equal(roomOpen(f.state, 'after'), false);
  for (let i = 0; i < config.extractionCost; i++) {
    const player = [a,b,c][i % 3];
    if (i && i % 3 === 0) f.refresh();
    f.put(player, OBJECTIVES.exits.B);
    f.send(player, 'extract', { target: 'B' });
    assert.equal(f.state.exits.B.open, i === config.extractionCost - 1);
  }
  f.send(a, 'escape', { target: 'B' });
  assert.equal(f.get(a).escaped, true);
  assert.equal(f.state.phase, 'playing');
});

test('weighted loot is finite, capacity survives full searches, pickup is atomic and Tilt Juice keeps the refresh clock', () => {
  const f = fixture();
  const [a,b] = f.survivors;
  const items = Object.values(f.state.items);
  assert.equal(items.length, 13);
  assert.equal(items.filter(item => item.type === 'tiltJuice').length, 3);
  assert.equal(new Set(items.map(item => item.container)).size, 13);
  assert.notDeepEqual(items.map(item => item.container), Object.values(fixture(44).state.items).map(item => item.container));
  const juice = items.find(item => item.type === 'tiltJuice');
  const site = lootSites.find(value => value.id === juice.container);
  for (const item of items.filter(value => value.id !== juice.id).slice(0, config.inventoryCapacity)) Object.assign(item, { status: 'held', owner: a.id });
  f.put(a, site.tile, site.floor);
  f.put(b, site.tile, site.floor);
  f.send(a, 'search', { target: site.id });
  assert.equal(f.get(a).ap, 0);
  assert.equal(f.state.items[juice.id].status, 'discovered');
  assert.throws(() => f.send(a, 'pickup', { target: juice.id }), /full/);
  const previous = f.get(b).seq;
  f.send(b, 'pickup', { target: juice.id });
  assert.throws(() => f.send(b, 'pickup', { target: juice.id }, previous), /advanced/);
  f.send(a, 'drop', { item: held(f.state, f.get(a))[0].id });
  assert.throws(() => f.send(a, 'pickup', { target: juice.id }), /no longer available/);
  f.send(b, 'drop', { item: juice.id });
  f.send(a, 'pickup', { target: juice.id });
  const refreshAt = nextRefresh(f.state, config);
  f.get(a).mp = 0;
  f.send(a, 'use', { item: juice.id });
  assert.equal(f.get(a).mp, 20);
  assert.equal(f.get(a).ap, 0);
  assert.equal(nextRefresh(f.state, config), refreshAt);
  assert.equal(f.state.items[juice.id].status, 'consumed');
});

test('server snapshots omit hidden positions, private inventory, role data, loot placement and submissions', () => {
  const f = fixture();
  const [a,b] = f.survivors;
  f.put(a, '4,4', 'B1');
  f.put(b, '4,4', 'L0');
  const data = f.project(a);
  for (const peer of data.players.filter(seat => seat.id !== a.id)) {
    for (const key of ['position','role','resources','hp','inventory','intelligence','submitted']) {
      assert.ok(!Object.hasOwn(peer, key), key);
    }
  }
  for (const key of ['items','intelligence','submissions','traps','revealedKiller']) assert.ok(!Object.hasOwn(data, key), key);
  assert.ok(!Object.hasOwn(data.me, 'restricted'));
  assert.ok(!Object.hasOwn(data.me.resources, 'restricted'));
  assert.equal(f.project(b).gates.length, 0);
  assert.equal(f.project(b).map.layout, 'lockdown-hq');
});


test('the six-seat host can manage bots and a joining human can replace a lobby bot', () => {
  const [host, guest, dropIn] = identities;
  const state = createMatch('ABCD23', host);
  const send = (who, action) => apply(state, who.subject, { action, epoch: state.epoch,
    seq: state.players.find(player => player.subject === who.subject).seq }, config, board, startTime);
  joinMatch(state, guest, config.seats);
  assert.equal(view(state, host, config, board, startTime).bots, true);
  assert.throws(() => send(guest, 'fillBots'), /Only the lobby host/);
  send(host, 'fillBots');
  assert.equal(state.players.length, 6);
  assert.equal(state.players.filter(player => player.bot && player.ready).length, 4);
  joinMatch(state, dropIn, config.seats);
  assert.equal(state.players.length, 6);
  assert.equal(state.players.filter(player => player.bot).length, 3);
  send(host, 'removeBots');
  assert.equal(state.players.length, 3);
});

test('five bots share the normal resource clock and open extraction with one idle human', () => {
  const [host] = identities;
  const state = createMatch('ABCD23', host);
  const random = seeded(0);
  for (const action of ['fillBots', 'ready', 'start']) {
    apply(state, host.subject, { action, ready: true, seq: state.players[0].seq, epoch: state.epoch },
      config, board, startTime, { random });
  }
  assert.equal(state.players.length, 6);
  assert.equal(state.players.filter(player => player.role === 'Killer').length, 1);
  assert.equal(botMatchAlarmAt(state, config), startTime + config.botDelayMs);
  const first = state.players[1];
  assert.equal(advanceWithBots(state, config, board, startTime + config.botDelayMs), true);
  assert.ok(first.route || first.ap === 0 || first.kap === 0);
  advanceWithBots(state, config, board, startTime + config.naturalMs);
  assert.equal(fullPower(state), true);
  assert.equal(state.exits.A.open, true);
  assert.ok(state.players.some(player => player.bot && player.escaped));
  assert.ok(state.players.every(player => player.ap >= 0 && player.kap >= 0 && player.mp >= 0));
});

test('HUD reports only its seat’s permissions, recovery and timers', () => {
  const f = fixture();
  const [local, remote] = f.survivors;
  assert.equal(config.inventoryCapacity, 4);
  assert.equal(config.downedMovement, 5);
  assert.equal(f.project(local).me.hud.abilities.exclusive.state, 'locked');
  assert.equal(f.project(f.killer).me.hud.abilities.exclusive.state, 'locked');
  assert.ok(!('attack' in f.project(f.killer).me.hud.abilities));
  assert.ok(f.project(local).players.every(player => !('hud' in player) && !('inventory' in player)));

  f.put(local, OBJECTIVES.generators.vault);
  const contribution = f.project(local).me.interactions.find(entry => entry.action === 'generator');
  assert.deepEqual(contribution.cost, { amount: 1, resource: 'AP' });
  f.send(local, 'generator', { target: 'vault' });
  assert.ok(f.project(local).me.hud.blocked.some(entry => entry.reason === 'Requires 1 AP'));
  f.get(remote).statusEffects = [{ id: 'silenced', untilRefresh: true }];
  assert.equal(f.project(remote).me.hud.effects[0].id, 'silenced');
  assert.equal(f.project(local).me.hud.effects.length, 0);
  assert.throws(() => f.send(remote, 'radio', { text: 'Hello' }), /Communications are blocked/);
  f.refresh();
  assert.equal(f.project(remote).me.hud.effects.length, 0);

  Object.assign(f.get(local), { dead: true, deaths: 1, hp: 0 });
  assert.equal(f.project(local).me.hud.recovery.state, 'knocked-out');
  power(f, ['vault','workshop']);
  assert.equal(f.project(local).me.hud.recovery.state, 'revivable');
  Object.assign(f.get(local), { dead: false, hp: 1 });
  assert.equal(f.project(local).me.hud.lastChance, true);
  beginLockdown(f.state, 'survivor', f.now, config);
  assert.equal(f.project(f.killer).me.hud.abilities.attack.state, 'unavailable');
  assert.ok(!('attack' in f.project(local).me.hud.abilities));
});

test('HUD caps identification grace at natural Lockdown and projects actual release timing', () => {
  const f = fixture();
  const player = f.survivors[0];
  const natural = f.state.startedAt + config.naturalMs;
  f.seek(natural - 45_000);
  power(f);
  assert.equal(f.project(player).clock.graceAt, natural);
  const gate = GATES[0];
  f.put(player, gate.switches[0], 'B1');
  f.state.gates[gate.id].state = 'closed';
  f.send(player, 'manual', { target: gate.id });
  assert.equal(f.project(player).me.hud.manual.end - f.project(player).me.hud.manual.start, config.manualMs);
  assert.deepEqual(f.project(player).me.hud.manual.cost, { amount: 1, resource: 'AP', timing: 'on completion' });
  assert.equal(f.project(f.survivors[1]).me.hud.manual, null);
});

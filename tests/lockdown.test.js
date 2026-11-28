import assert from 'node:assert/strict';
import test from 'node:test';
import { makeBoard } from '../server/board.js';
import { createMatch, joinMatch } from '../server/lobby.js';
import { LOCKDOWN, STATIONS } from '../server/lockdown/config.js';
import { applyLockdownAction, viewLockdown } from '../server/lockdown/match.js';
import { advanceLockdown, lockdownAlarmAt } from '../server/lockdown/bots.js';
import { damage } from '../server/lockdown/health.js';
import { createCaches } from '../server/lockdown/inventory.js';
import { canSee } from '../server/lockdown/visibility.js';
import { createPower, operational, restoreStation, viewPower } from '../server/lockdown/power.js';

const board = makeBoard(LOCKDOWN.map);
function setup(size = 6, config = LOCKDOWN) {
  const seats = Array.from({ length: size }, (_, i) => ({ subject: `seat-${i}`, name: `Player ${i}` }));
  const state = createMatch('ABCDEF', seats[0]);
  let now = 1;
  const act = (i, action, fields = {}, random = () => 0) => {
    const p = state.players[i];
    applyLockdownAction(state, p.subject, { action, epoch: state.epoch, seq: p.seq, ...fields }, config, board, now++,
      { random, die: () => 6 });
  };
  seats.slice(1).forEach(s => joinMatch(state, s));
  seats.forEach((_, i) => act(i, 'ready', { ready: true }));
  const view = i => viewLockdown(state, seats[i], config, board);
  return { state, act, view, seats };
}

test('Lockdown starts with one private Killer and runs D6 turns independently of legacy evidence', () => {
  for (const n of [6,7,8]) {
    const { state, act, view } = setup(n);
    act(0, 'start', {}, max => max - 1);
    assert.deepEqual(state.players.map(p => p.role), [...Array(n-1).fill('Survivor'), 'Killer']);
    assert.ok(!state.library && !state.solution && !state.conference);
    for (let i = 0; i < n; i++) {
      const snapshot = view(i);
      assert.equal(snapshot.mode, 'lockdown');
      assert.equal(snapshot.me.ability, null);
      assert.ok(snapshot.players.every(p => !Object.hasOwn(p, 'role') && !Object.hasOwn(p, 'inventory')));
    }
    assert.throws(() => act(1, 'roll'), /not your turn/);
    act(0, 'roll');
    assert.equal(view(0).me.die, 6);
    assert.throws(() => act(0, 'move', { to: '0,0' }), /legal destination/);
    act(0, 'move', { to: Object.keys(view(0).me.routes)[0] });
    assert.deepEqual(view(0).me.routes, {});
    act(0, 'end');
    assert.equal(view(1).active, view(1).me.id);
  }
});

test('all sixteen power combinations yield exact quarter and room dependencies', () => {
  const rooms = Object.keys(STATIONS);
  const feeds = { after: ['vault','workshop'], control: ['vault','high'], kitchen: ['high','back'], office: ['workshop','back'] };
  for (let mask = 0; mask < 16; mask++) {
    const power = createPower();
    const restored = rooms.filter((_, i) => mask & (1 << i));
    for (const room of restored) {
      assert.equal(restoreStation(power, room), true);
      assert.equal(restoreStation(power, room), false);
    }
    assert.equal(restoreStation(power, 'after'), false);
    const projection = viewPower(power, 10);
    assert.equal(projection.percent, 25 * restored.length);
    assert.equal(projection.rooms.casino.operational, mask === 15);
    for (const room of rooms) {
      assert.equal(projection.quadrants[STATIONS[room]], restored.includes(room));
      assert.equal(projection.rooms[room].operational, restored.includes(room));
    }
    for (const [room, sources] of Object.entries(feeds)) {
      const expected = sources.filter(s => restored.includes(s)).length * 50;
      assert.deepEqual(projection.rooms[room], { percent: expected, operational: expected === 100 });
      power.disruptedUntil[room] = 12;
      assert.equal(operational(power, room, 10), false);
      assert.equal(operational(power, room, 12), expected === 100);
    }
  }
});

test('station actions are in-room, once per turn, and sync to all seats', () => {
  const { state, act, view } = setup();
  act(0, 'start');
  act(0, 'roll');
  assert.throws(() => act(0, 'room', { option: 'activatePower' }), /unavailable/);
  state.players[0].position='5,4';
  act(0, 'room', { option: 'activatePower' });
  assert.equal(view(3).power.rooms.after.percent, 50);
  assert.equal(view(3).power.rooms.after.operational, false);
  assert.throws(() => act(0, 'room', { option: 'activatePower' }), /unavailable/);
  assert.throws(() => act(0, 'accuse'), /Unknown Lockdown action/);
});

function running(config = LOCKDOWN) {
  const context = setup(6, config);
  context.act(0, 'start', {}, max => max - 1);
  return { ...context, next(i) {
    while (context.state.turn !== i) context.act(context.state.turn, 'end');
  } };
}

test('trap placement stays private except for a direct witness, and a trap is single-use', () => {
  const { state, act, view, next } = running();
  const [victim, witness, hidden, , , killer] = state.players;
  Object.assign(victim, { position: '3,4' });
  Object.assign(witness, { position: '6,4' });
  // Directly outside the closed B doorway, behind the room boundary.
  Object.assign(hidden, { position: '5,7' });
  Object.assign(killer, { position: '4,4' });
  act(0, 'roll');
  assert.throws(() => act(0, 'room', { option: 'placeTrap' }), /unavailable/);
  next(5);
  act(5, 'roll');
  const duplicate = { epoch: state.epoch, seq: killer.seq };
  act(5, 'room', { option: 'placeTrap' });
  assert.throws(() => act(5, 'room', { option: 'placeTrap', ...duplicate }), /match has advanced/);
  assert.deepEqual(view(5).me.traps, ['4,4']);
  assert.equal(view(1).me.observations[0].player, killer.id);
  assert.deepEqual(view(2).me.observations, []);
  assert.ok(!Object.hasOwn(view(2).me, 'traps'));
  assert.ok(view(2).players.every(p => !Object.hasOwn(p,'role') && !Object.hasOwn(p,'hp')));
  next(0);
  act(0, 'roll');
  assert.deepEqual(view(0).me.routes['5,4'], ['4,4','5,4']);
  act(0, 'move', { to: '5,4' });
  assert.equal(victim.position, '4,4');
  assert.equal(view(0).me.hp, 1);
  assert.equal(state.traps.length, 0);
  assert.deepEqual(view(2).me.observations, []);
  next(5);
  act(5, 'roll');
  act(5, 'room', { option: 'placeTrap' });
  victim.position = '3,4';
  next(0);
  act(0, 'roll');
  act(0, 'move', { to: '4,4' });
  assert.equal(view(0).me.status, 'downed');
  assert.equal(view(0).me.downedRemaining, 5);
  assert.equal(view(0).me.vision.reach, 18);
  act(0, 'end');
  assert.equal(victim.downedRemaining, 5, 'The turn on which a trap caused the injury is not a downed turn.');
});

test('directional Yells carry no player or tile ID, and a crawl uses the same legal grid', () => {
  const { state, act, view, next } = running();
  const [p, listener, far] = state.players;
  Object.assign(p, { position: '14,17' });
  Object.assign(listener, { position: '13,17' });
  Object.assign(far, { position: '32,29' });
  damage(p, 2, state.completedTurns, LOCKDOWN);
  assert.throws(() => act(0, 'roll'), /cannot roll/);
  act(0, 'room', { option: 'yell' });
  assert.deepEqual(view(1).me.distress, [{ direction: 'east', turn: 1 }]);
  assert.deepEqual(view(2).me.distress, []);
  assert.throws(() => act(0, 'room', { option: 'crawl' }), /unavailable/);
  act(0, 'end');
  next(0);
  act(0, 'room', { option: 'crawl' }, n => n-1);
  assert.equal(view(0).me.die, 3);
  assert.ok(Object.values(view(0).me.routes).every(route => route.length <= 3));
  assert.throws(() => act(0, 'room', { option: 'yell' }), /unavailable/);
  act(0, 'move', { to: Object.keys(view(0).me.routes)[0] });
  assert.equal(p.downedRemaining, 5);
  act(0, 'end');
  assert.equal(p.downedRemaining, 4);
});

test('direct rescue needs an adjacent Survivor, and standing health changes stay private', () => {
  const { state, act, view } = running();
  const [helper, patient, far] = state.players;
  Object.assign(helper, { position: '4,4', inventory: ['healthPack'] });
  patient.position = '5,4';
  far.position = '6,6';
  damage(patient, 2, 0, LOCKDOWN);
  damage(far, 2, 0, LOCKDOWN);
  act(0, 'roll');
  assert.deepEqual(view(0).me.rescueTargets, [patient.id]);
  assert.throws(() => act(0, 'room', { option: 'rescue', target: far.id }), /adjacent/);
  act(0, 'room', { option: 'rescue', target: patient.id });
  assert.equal(view(1).me.hp, 1);
  assert.equal(view(1).me.downedRemaining, null);
  assert.deepEqual(helper.inventory, ['healthPack']);
  assert.ok(!Object.hasOwn(view(2).players[1], 'hp'));
});

test('five own turns, powered-lounge revival with one pack, and permanent second death', () => {
  const { state, act, view, next } = running();
  const [patient, helper] = state.players;
  patient.position = '5,4';
  function letDie() {
    next(0);
    const startTurn = state.completedTurns;
    damage(patient, 2, startTurn, LOCKDOWN);
    act(0, 'end');
    for (let count=5; count>0; count--) {
      next(0);
      assert.equal(view(0).me.downedRemaining, count);
      act(0, 'end');
    }
  }
  letDie();
  assert.equal(view(0).me.status, 'dead');
  assert.equal(view(0).me.deaths, 1);
  assert.ok(view(0).players.every(p => !p.position));
  assert.equal(view(0).power, null);
  helper.position = board.anchor('after');
  act(1, 'roll');
  assert.throws(() => act(1, 'room', { option: 'revive', target: patient.id }), /unavailable/);
  restoreStation(state.power, 'vault');
  restoreStation(state.power, 'workshop');
  assert.throws(() => act(1, 'room', { option: 'revive', target: patient.id }), /unavailable/);
  helper.inventory.push('healthPack', 'healthPack');
  const revision = { seq: helper.seq, epoch: state.epoch };
  act(1, 'room', { option: 'revive', target: patient.id });
  assert.equal(patient.position, board.anchor('after'));
  assert.equal(view(0).me.hp, LOCKDOWN.reviveHp);
  assert.deepEqual(helper.inventory, ['healthPack']);
  assert.throws(() => act(1, 'room', { option: 'revive', target: patient.id, ...revision }), /advanced/);
  letDie();
  assert.equal(view(0).me.deaths, 2);
  act(1, 'roll');
  assert.throws(() => act(1, 'room', { option: 'revive', target: patient.id }), /unavailable/);
  assert.deepEqual(helper.inventory, ['healthPack']);
});

test('room caches are scarce, searches cannot duplicate a shared item, and Kitchen medicine is finite', () => {
  for (let population=6; population<=8; population++) {
    const supply=Object.values(createCaches(LOCKDOWN,population,()=>0)).flat();
    for (const [id,count] of Object.entries(LOCKDOWN.itemsByPopulation[population])) {
      assert.equal(supply.filter(item => item === id).length,count);
      assert.ok(count < population-1);
    }
  }
  const { state, act, view, next } = running({ ...LOCKDOWN, kitchenSupply: 1 });
  const [a,b] = state.players;
  a.position=b.position=board.anchor('kitchen');
  state.caches.kitchen=['healthPack'];
  act(0,'roll');
  act(0,'room',{option:'searchCache'});
  assert.deepEqual(a.inventory,['healthPack']);
  assert.throws(() => act(0,'room',{option:'searchCache'}), /unavailable/);
  next(1);
  act(1,'roll');
  act(1,'room',{option:'searchCache'});
  assert.deepEqual(b.inventory,[]);
  assert.equal(view(1).me.feedback,'You found nothing in this cache.');
  next(0);
  damage(a,1,state.completedTurns,LOCKDOWN);
  damage(b,1,state.completedTurns,LOCKDOWN);
  act(0,'roll');
  assert.throws(() => act(0,'room',{option:'kitchenHeal'}),/unavailable/);
  restoreStation(state.power,'high');
  restoreStation(state.power,'back');
  act(0,'room',{option:'kitchenHeal'});
  assert.equal(view(0).me.hp,2);
  assert.equal(view(0).kitchenSupply,0);
  next(1);
  act(1,'roll');
  assert.throws(() => act(1,'room',{option:'kitchenHeal'}),/unavailable/);
  next(0);
  damage(a,1,state.completedTurns,LOCKDOWN);
  act(0,'roll');
  act(0,'room',{option:'heal'});
  assert.equal(a.hp,2);
  assert.deepEqual(a.inventory,[]);
});

test('Walkies include the Killer and hide prior messages from new owners, with local notes only', () => {
  const config = { ...LOCKDOWN, radio: { ...LOCKDOWN.radio, cooldownMs: 0 } };
  const { state, act, view } = running(config);
  const [writer, newcomer, resident, far, , killer] = state.players;
  writer.inventory=['walkie','notepad'];
  resident.inventory=['walkie'];
  killer.inventory=['walkie'];
  const loc = board.anchor('after');
  writer.position=resident.position=loc;
  newcomer.position=board.anchor('kitchen');
  far.position=board.anchor('high');
  assert.throws(() => act(1,'radio',{text:'hello'}),/Walkie required|Walkie is required/);
  act(5,'radio',{text:'I saw nothing.'});
  assert.equal(view(0).me.radio[0].player,killer.id);
  assert.equal(view(3).me.radio,null);
  act(0,'roll');
  act(0,'room',{option:'leaveNote',text:'  Try the Vault.  '});
  assert.equal(view(2).me.notes[0].text,'Try the Vault.');
  assert.deepEqual(view(3).me.notes,[]);
  assert.ok(!Object.hasOwn(view(2).me.notes[0],'author'));
  act(0,'end');
  state.caches.kitchen=['walkie'];
  act(1,'roll');
  act(1,'room',{option:'searchCache'});
  assert.deepEqual(view(1).me.radio,[]);
  act(1,'radio',{text:'Radio check'});
  assert.equal(view(5).me.radio.at(-1).text,'Radio check');
  assert.equal(view(1).me.radio.length,1);
});

test('a flashlight beam replaces peripheral visibility and power never increases disclosure', () => {
  const { state, act, view } = running();
  const [observer, east, west, behindWall] = state.players;
  observer.position='13,17';
  east.position='14,17';
  west.position='11,17';
  behindWall.position='7,17';
  observer.inventory=['flashlight'];
  assert.equal(canSee(state,observer,west.position,board,LOCKDOWN),true);
  act(0,'room',{option:'flashlight',facing:'E'});
  assert.equal(view(0).me.vision.kind,'beam');
  assert.ok(view(0).players[1].position);
  assert.ok(!view(0).players[2].position && !view(0).players[3].position);
  for (const station of Object.keys(STATIONS)) restoreStation(state.power,station);
  assert.ok(!view(0).players[2].position && !view(0).players[3].position);
  act(0,'room',{option:'flashlight',facing:'off'});
  assert.ok(view(0).players[2].position);
});

test('escape is individual, requires the exact powered tile, and a finished playtest can reopen', () => {
  const { state, act, view, next } = running();
  const [p,,,,,killer]=state.players;
  p.position=LOCKDOWN.hatchTile;
  act(0,'roll');
  assert.throws(()=>act(0,'room',{option:'escape'}),/unavailable/);
  Object.keys(STATIONS).forEach(room=>restoreStation(state.power,room));
  p.position='18,17';
  assert.throws(()=>act(0,'room',{option:'escape'}),/unavailable/);
  act(0,'move',{to: LOCKDOWN.hatchTile});
  act(0,'room',{option:'escape'});
  assert.equal(view(0).me.status,'escaped');
  assert.equal(view(0).power,null);
  assert.ok(view(0).players.every(player=>!player.position));
  assert.equal(view(1).phase,'turn');
  next(5);
  killer.position=LOCKDOWN.hatchTile;
  act(5,'roll');
  assert.throws(()=>act(5,'room',{option:'escape'}),/unavailable/);
  assert.throws(()=>act(5,'finishPlaytest'),/Only the host/);
  act(0,'finishPlaytest');
  assert.equal(view(1).result.escaped,1);
  act(0,'rematch');
  assert.equal(view(1).phase,'lobby');
  assert.ok(!state.power && !state.matchId && !state.players[0].role);
});

test('bots use the same authorities to restore all four stations and run a complete escape match', () => {
  const { state, act, view } = setup();
  act(0,'start',{}, n=>n-1);
  state.players.forEach(p=>p.bot=true);
  for (let turn=0;turn<240 && state.phase==='turn';turn++) {
    const time=lockdownAlarmAt(state,LOCKDOWN);
    assert.equal(advanceLockdown(state,LOCKDOWN,board,time,{random:()=>0,die:()=>6}),true);
  }
  assert.equal(state.phase,'finished');
  assert.equal(state.power.restored.length,4);
  assert.ok(view(0).result.escaped > 0);
});

test('a test-only Survivor specialization changes legal range without changing the D6', () => {
  const character = LOCKDOWN.suspects[0];
  const config = { ...LOCKDOWN, abilities: { ...LOCKDOWN.abilities, [character]: {
    Survivor: { name: 'Test movement bonus', description: 'Two added spaces.', movement: { bonus: 2 } },
    Killer: null,
  } } };
  const { state, act, view } = running(config);
  state.players[0].position = '12,8';
  act(0,'roll');
  assert.equal(view(0).me.die,6);
  assert.equal(view(0).me.allowance,8);
  assert.ok(Object.values(view(0).me.routes).some(path => path.length === 8));
  assert.equal(view(0).me.ability.name,'Test movement bonus');
  assert.ok(view(1).players.every(p => !Object.hasOwn(p,'ability')));
});

test('the alternate team-turn countdown uses the configured duration', () => {
  const config = { ...LOCKDOWN, downedClock:'global', downedTurns:2 };
  const { state, act, view } = running(config);
  damage(state.players[0],2,0,config);
  act(0,'end');
  assert.equal(view(0).me.downedRemaining,2);
  act(1,'end');
  assert.equal(view(0).me.downedRemaining,1);
  act(2,'end');
  assert.equal(view(0).me.status,'dead');
});

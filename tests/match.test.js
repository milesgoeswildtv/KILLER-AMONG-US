import assert from 'node:assert/strict';
import test from 'node:test';
import { makeBoard } from '../server/board.js';
import { CONFERENCE, DOMAINS, gameConfig, LAB, TURN_MS } from '../server/config.js';
import { allows, casePools, dealHands, generateEvidence, validateEvidence } from '../server/evidence.js';
import { advanceClock, applyAction, createMatch, joinMatch, viewMatch } from '../server/match.js';

const zero = () => 0;
const identities = Array.from({ length: 9 }, (_, i) => ({ subject: 'account-' + i, name: 'Player ' + (i + 1) }));
const board = makeBoard(LAB.map);
const rules = { die: () => 6, random: zero };

function fixture(size = 6, config = LAB) {
  const graph = config === LAB ? board : makeBoard(config.map);
  const state = createMatch('ABCDEF', identities[0]);
  for (const identity of identities.slice(1, size)) joinMatch(state, identity);
  const act = (seat, action, data = {}, rng = rules) => {
    const seq = state.players.find(p => p.subject === identities[seat].subject)?.seq;
    applyAction(state, identities[seat].subject, { action, epoch: state.epoch, seq, ...data }, config, graph, 2000, rng);
  };
  const view = (seat, now = 2000) => viewMatch(state, identities[seat], config, graph, now);
  function start() {
    for (let i = 0; i < size; i++) act(i, 'ready', { ready: true });
    act(0, 'start');
  }
  function countdown(rng = rules) { return advanceClock(state, state.deadline, rng); }
  function conference() { while (state.phase === 'turn') act(state.turn, 'end'); }
  const cycle = () => { for (let i = 0; i < size; i++) act(state.turn, 'end'); };
  return { state, act, start, view, countdown, conference, cycle };
}

function grantClues(state, seat, size = 3) {
  state.players[seat].position = '19,16';
  state.players[seat].found = Object.fromEntries(DOMAINS.slice(0, size).map(id => [id, state.library[id].A]));
}

test('release is gated; 6–8 ready players get exactly one private Killer', () => {
  assert.equal(gameConfig(false), null);
  assert.equal(gameConfig(false, true), LAB);
  assert.equal(gameConfig(false, true).approved, false);
  assert.throws(() => fixture(5).start(), /Six to eight/);
  assert.throws(() => fixture(9), /full/);
  for (const size of [6, 7, 8]) {
    const f = fixture(size);
    assert.throws(() => f.act(1, 'start'), /Only the host/);
    assert.throws(() => f.act(0, 'start'), /must all be ready/);
    f.start();
    const views = f.state.players.map((_, seat) => f.view(seat));
    assert.equal(views.filter(v => v.me.role === 'Killer').length, 1);
    assert.deepEqual(views[0].me.hand, [null, null, null]);
    assert.equal(views[1].me.hand.length, 3);
    for (const v of views) {
      assert.equal(v.result, null);
      assert.equal(v.players.some(p => 'role' in p || 'subject' in p || 'hand' in p), false);
      assert.equal('library' in v || 'solution' in v, false);
    }
  }
});

test('all 256 evidence selections resolve uniquely for every configured solution', () => {
  const pools = casePools(LAB);
  for (const who of pools.who) for (const weapon of pools.weapon) for (const room of pools.room) {
    const solution = { who, weapon, room };
    const library = generateEvidence(solution, pools, zero);
    for (const pair of Object.values(library)) {
      assert.notEqual(pair.A.text, pair.B.text);
      assert.equal(allows(pair.A, solution[pair.A.type]), true);
      assert.equal(allows(pair.B, solution[pair.B.type]), true);
    }
    for (const hand of dealHands(identities.slice(0, 8), solution, pools, zero)) {
      assert.equal(hand.length, 3);
      assert.equal(new Set(hand.map(c => c.type + c.name)).size, 3);
      assert.ok(hand.every(c => c.name !== solution[{ Suspect: 'who', Weapon: 'weapon', Room: 'room' }[c.type]]));
    }
  }
  const solution = { who: pools.who[0], weapon: pools.weapon[0], room: pools.room[0] };
  const invalid = generateEvidence(solution, pools, zero);
  invalid.vault.B.values = [];
  assert.throws(() => validateEvidence(invalid, solution, pools), /equivalent/);
});

test('tile graph obeys walls, room entry, routing, Casino entrances, secret passages and occupied tiles', () => {
  assert.deepEqual([board.publicMap.width, board.publicMap.height], [35, 33]);
  assert.deepEqual(board.routes('8,4', 2, 'A', true)['7,4'], ['7,4']);
  assert.equal(board.routes('8,4', 2, 'A', true)['6,4'], undefined);
  assert.equal(board.routes('8,4', 1, 'B', true)['7,4'], undefined);
  assert.deepEqual(board.routes('5,7', 1, 'B', true)['5,6'], ['5,6']);
  const routes = board.routes('10,10', 2, 'A', true, new Set(['11,10']));
  assert.equal(routes['11,10'], undefined);
  assert.deepEqual(routes['12,10'], ['11,10', '12,10']);
  assert.equal(routes['13,10'], undefined);
  assert.deepEqual(board.routes('5,4', 1, 'A', true)['32,30'], ['32,30']);
  assert.equal(board.routes('5,4', 1, 'A', false)['32,30'], undefined);
  assert.deepEqual(board.routes('32,4', 1, 'A', true)['5,30'], ['5,30']);
  for (const before of ['19,14', '22,17', '19,20', '15,17']) for (const side of ['A', 'B']) {
    assert.ok(Object.keys(board.routes(before, 1, side, false)).some(cell => board.roomAt(cell) === 'casino'));
  }
  const walled = makeBoard({ ...LAB.map, walls: [[10, 10, 11, 10]] });
  assert.equal(walled.routes('10,10', 1, 'A', true)['11,10'], undefined);
});

test('rolls, movement paths, turn ownership and stale commands are checked server-side', () => {
  const f = fixture();
  f.start();
  assert.throws(() => f.act(1, 'roll'), /cannot roll/);
  assert.throws(() => f.act(0, 'move', { to: '19,15' }), /unavailable/);
  f.act(0, 'roll');
  assert.equal(f.view(0).me.die, 6);
  assert.equal(f.view(1).me.die, null);
  assert.throws(() => f.act(0, 'roll'), /cannot roll/);
  assert.throws(() => f.act(0, 'end', { seq: -1 }), /advanced/);
  assert.throws(() => f.act(0, 'move', { to: '1,1' }), /legal destination/);
  const target = Object.keys(f.view(0).me.routes)[0];
  f.act(0, 'move', { to: target, path: ['1,1'] });
  assert.deepEqual(f.view(0).me.travel.path, [target]);
  assert.equal(f.view(1).me.travel, null);
  assert.throws(() => f.act(0, 'move', { to: target }), /unavailable/);
});

test('failed search consumes the room action; successful search locks one sourceless clue', () => {
  const f = fixture();
  f.start();
  const p = f.state.players[0];
  p.position = '5,4';
  f.act(0, 'roll');
  f.act(0, 'room', { option: 'search' }, { die: () => 4 });
  assert.match(f.view(0).me.feedback, /attempt failed/);
  assert.equal(f.view(1).me.feedback, null);
  assert.deepEqual(f.view(0).me.evidence, []);
  assert.throws(() => f.act(0, 'room', { option: 'search' }), /unavailable/);
  f.cycle();
  f.act(0, 'roll');
  f.act(0, 'room', { option: 'search' }, { die: () => 1, random: () => 1 });
  assert.equal(p.found.vault, f.state.library.vault.B);
  assert.deepEqual(f.view(0).me.evidence, [{ text: p.found.vault.text }]);
  assert.deepEqual(f.view(1).me.evidence, []);
  f.cycle();
  f.act(0, 'roll');
  assert.throws(() => f.act(0, 'room', { option: 'search' }), /unavailable/);
  p.position = '19,16';
  assert.throws(() => f.act(0, 'room', { option: 'search' }), /unavailable/);
});

test('Control Room failures are private and both global switches work', () => {
  const f = fixture();
  f.start();
  f.state.players[0].position = '19,4';
  f.act(0, 'roll');
  f.state.players[1].position = '10,4';
  f.state.players[2].position = '6,4';
  const outside = f.view(1);
  assert.equal(outside.players[2].position, undefined);
  f.act(0, 'room', { option: 'routing' }, { die: () => 2 });
  assert.deepEqual(f.view(1), outside);
  for (const option of ['routing', 'passages', 'passages']) {
    f.cycle();
    f.act(0, 'roll');
    f.act(0, 'room', { option });
    if (option === 'routing') {
      assert.equal(f.view(1).routing, 'B');
      assert.equal(Object.hasOwn(f.view(1).players[2], 'position'), false);
    }
    if (f.view(1).round === 3) assert.equal(f.view(1).passageOpen, false);
  }
  assert.equal(f.view(1).passageOpen, true);
});

test('fog respects six legal spaces, map walls, doors and room interiors', () => {
  const sees = (a, b, side = 'A') => board.awareness(a, side, true).has(b);
  for (const [a, b, side, expected] of [
    ['10,10', '16,10', 'A', true], ['10,10', '17,10', 'A', false],
    ['10,4', '6,4', 'B', false], ['10,4', '6,4', 'A', true],
    ['2,2', '7,6', 'A', true], ['5,4', '32,30', 'A', false],
    ['2,10', '8,10', 'A', false],
  ]) {
    assert.equal(sees(a, b, side), expected, `${a} → ${b} (${side})`);
    assert.equal(sees(b, a, side), expected, `${b} → ${a} (${side})`);
  }

  // Put two rooms close together with legal doors on opposite sides of an
  // open corridor. World distance is short but opposing interiors block sight.
  const compact = makeBoard({
    ...LAB.map,
    rooms: { ...LAB.map.rooms, vault: [9, 2, 6, 5] },
    doors: {
      ...LAB.map.doors,
      vault: { A: [[14, 4, 15, 4]], B: [[12, 6, 12, 7]] },
      control: { A: [[16, 4, 15, 4], [19, 6, 19, 7]], B: [[21, 4, 22, 4]] },
    },
  });
  assert.deepEqual(compact.neighbors('15,4', 'A', false).filter(pos => compact.roomAt(pos)), ['16,4', '14,4']);
  assert.equal(compact.awareness('14,4', 'A', true).has('16,4'), false);
  assert.equal(compact.awareness('15,4', 'A', true).has('16,4'), true);
});

test('hidden movement and searches leave the observer snapshot unchanged; conference reveal is temporary', () => {
  const f = fixture();
  f.start();
  f.state.players[0].position = '8,4';
  f.state.players[1].position = '29,30';
  assert.equal(f.view(0).players[0].position, '8,4');
  f.act(0, 'roll');
  const withRoutes = f.view(0);
  assert.ok(Object.keys(withRoutes.me.routes).length);
  f.state.players[1].position = '29,29';
  assert.deepEqual(f.view(0), withRoutes);
  f.state.players[1].position = '29,30';
  f.act(0, 'end');
  f.act(1, 'roll');
  const before = f.view(0);
  f.act(1, 'move', { to: '30,30' });
  f.act(1, 'room', { option: 'search' });
  assert.deepEqual(f.view(1).me.travel.path, ['30,30']);
  assert.equal(f.view(1).me.evidence.length, 1);
  assert.equal(Object.hasOwn(before.players[1], 'position'), false);
  assert.deepEqual(f.view(0), before);
  assert.deepEqual(viewMatch(f.state, { ...identities[0], name: 'Renamed after reconnect' }, LAB, board), before);
  f.conference();
  for (const phase of ['discussion', 'voting', 'testimony']) {
    const view = f.view(0);
    assert.equal(view.phase, phase);
    assert.deepEqual(view.players.map(p => p.position), f.state.players.map(p => p.position));
    assert.equal(view.me.travel, null);
    f.countdown();
  }
  assert.equal(f.view(0).phase, 'turn');
  assert.equal(Object.hasOwn(f.view(0).players[1], 'position'), false);
});

test('secret passages remain legal movement shortcuts without disclosing the destination', () => {
  const f = fixture();
  f.start();
  f.state.players[0].position = '5,4';
  f.state.players[1].position = '29,30';
  f.state.passageOpen = false;
  f.act(0, 'roll');
  assert.equal(f.view(1).players[0].position, undefined);
  assert.throws(() => f.act(0, 'move', { to: '32,30' }), /legal destination/);
  f.state.passageOpen = true;
  assert.equal(f.view(1).players[0].position, undefined);
  f.act(0, 'move', { to: '32,30' });
  assert.equal(f.view(0).me.position, '32,30');
  assert.equal(f.view(1).players[0].position, undefined);
  assert.equal(f.view(1).me.travel, null);
});

test('ordinary tokens stay private in adjacent spaces, on the same tile, and in a shared room', () => {
  const f = fixture();
  f.start();
  f.state.players[0].position = '10,10';
  f.state.players[1].position = '11,10';
  f.state.players[1].piece = '/private-piece.webp';
  f.act(0, 'roll');
  const privateView = f.view(0);
  assert.ok(board.awareness('10,10', 'A', true).has('11,10'));
  assert.deepEqual(privateView.me.routes['11,10'], ['11,10']);
  assert.equal(Object.hasOwn(privateView.players[1], 'position'), false);
  assert.equal(Object.hasOwn(privateView.players[1], 'piece'), false);
  f.state.players[1].position = '12,10';
  assert.deepEqual(f.view(0), privateView);
  f.state.players[1].position = '11,10';
  f.act(0, 'move', { to: '11,10' });
  assert.equal(f.view(0).me.position, '11,10');
  assert.equal(f.view(0).players[1].position, undefined);
  assert.equal(f.view(1).players[0].position, undefined);
  f.state.players[0].position = '19,16';
  f.state.players[1].position = '19,17';
  assert.ok(board.awareness('19,16', 'A', true).has('19,17'));
  assert.equal(f.view(0).players[1].position, undefined);
  assert.equal(f.view(1).players[0].position, undefined);
});

test('a visible Flood Light occupant still blocks ending a move on that corridor tile', () => {
  const f = fixture();
  f.start();
  f.state.players[0].position = '5,13';
  f.state.players[1].position = '5,12';
  f.act(0, 'roll');
  assert.ok(f.view(0).me.routes['5,12']);
  f.state.lighting = { wing: 'WEST', expiresAtTurn: 6 };
  assert.equal(f.view(0).players[1].position, '5,12');
  assert.equal(f.view(0).me.routes['5,12'], undefined);
  assert.deepEqual(f.view(0).me.routes['5,11'], ['5,12', '5,11']);
  assert.throws(() => f.act(0, 'move', { to: '5,12' }), /legal destination/);
});

test('lighting is private on failure, reveals current occupants only, replaces the wing and expires in one player cycle', () => {
  const f = fixture();
  f.start();
  f.state.players[0].position = '19,30';
  f.state.players[1].position = '5,9';
  f.state.players[2].position = '32,9';
  f.act(0, 'roll');
  const blind = f.view(3);
  f.act(0, 'room', { option: 'WEST' }, { die: () => 5 });
  assert.deepEqual(f.view(3), blind);
  f.cycle();
  f.act(0, 'roll');
  f.act(0, 'room', { option: 'WEST' });
  const west = f.view(0).lights;
  assert.deepEqual(west, { wing: 'WEST', tiles: [...board.spotlight.WEST], turnsRemaining: 6,
    activation: { id: 6, remainingMs: 4500 }, exposure: null });
  for (let seat = 1; seat < 6; seat++) assert.deepEqual(f.view(seat).lights, west);
  assert.equal(f.view(3, 6500).lights.activation, null);
  assert.equal(f.view(3).players[1].position, '5,9');
  assert.equal(f.view(3).players[2].position, undefined);
  f.act(0, 'end');
  f.act(1, 'roll');
  f.act(1, 'move', { to: '5,8' });
  assert.equal(f.view(3).players[1].position, undefined);
  assert.equal(f.view(3).me.travel, null);
  f.state.players[1].position = '5,10';
  assert.equal(f.view(3).players[1].position, '5,10');
  for (const seat of [1, 2]) f.act(seat, 'end');
  f.state.players[3].position = '19,31';
  f.act(3, 'roll');
  f.act(3, 'room', { option: 'EAST' });
  assert.equal(f.view(4).lights.wing, 'EAST');
  assert.equal(f.view(4).lights.turnsRemaining, 6);
  assert.equal(f.view(4).lights.tiles.length, 8);
  assert.equal(f.view(4).players[1].position, undefined);
  assert.equal(f.view(4).players[2].position, '32,9');
  for (const seat of [3, 4, 5, 0, 1]) f.act(seat, 'end');
  assert.equal(f.view(4).lights.wing, 'EAST');
  assert.equal(f.view(4).lights.turnsRemaining, 1);
  f.act(2, 'end');
  assert.equal(f.view(4).lights, null);
  assert.equal(f.view(4).players[2].position, undefined);
});

test('Flood Lights require the active Back Office seat and succeed only on 1 or 6', () => {
  for (let result = 1; result <= 6; result++) {
    const f = fixture();
    f.start();
    f.state.players[0].position = '32,30'; // Back Room is a different room.
    f.state.players[1].position = '19,30';
    f.act(0, 'roll');
    const dice = { die: () => result };
    assert.throws(() => f.act(0, 'room', { option: 'EAST' }, dice), /unavailable/);
    assert.throws(() => f.act(1, 'room', { option: 'EAST' }, dice), /unavailable/);
    f.state.players[0].position = '19,31';
    assert.deepEqual(f.view(0).me.actions.filter(action => action !== 'search'), ['WEST', 'EAST']);
    const observer = f.view(2);
    f.act(0, 'room', { option: 'EAST' }, dice);
    assert.throws(() => f.act(0, 'room', { option: 'WEST' }, dice), /unavailable/);
    if (result === 1 || result === 6) {
      assert.equal(f.view(2).lights.wing, 'EAST');
      assert.ok(f.view(2).lights.activation);
    } else {
      assert.match(f.view(0).me.feedback, new RegExp(`Rolled ${result}.*failed`));
      assert.deepEqual(f.view(2), observer);
    }
  }
});

test('a lit corridor crossing gives each player the same anonymous pulse without a location trail', () => {
  const f = fixture();
  f.start();
  f.state.players[0].position = '19,30';
  f.state.players[1].position = '5,8';
  f.state.players[2].position = '5,7';
  f.state.players[3].position = '16,4';
  f.act(0, 'roll');
  f.act(0, 'room', { option: 'WEST' });
  f.act(0, 'end');
  f.act(1, 'roll');
  f.act(1, 'move', { to: '5,13' });
  const pulse = { id: 1, remainingMs: 2800 };
  for (let seat = 0; seat < 6; seat++) assert.deepEqual(f.view(seat).lights.exposure, pulse);
  assert.ok(f.view(1).me.travel.path.includes('5,10'));
  assert.ok(board.awareness('5,7', 'A', true).has('5,13'));
  assert.equal(f.view(2).players[1].position, undefined);
  assert.equal(f.view(3).players[1].position, undefined);
  assert.equal(f.view(3).me.travel, null);
  assert.equal(f.view(3, 4800).lights.exposure, null);
  assert.equal(f.view(3, 4800).players[1].position, undefined);
  assert.deepEqual(viewMatch(f.state, identities[3], LAB, board, 4800), f.view(3, 4800));
});

test('lighting follows grid coordinates across door changes and counts turns across a conference', () => {
  const f = fixture();
  f.start();
  for (let i = 0; i < CONFERENCE.rounds - 1; i++) f.cycle();
  f.state.players[1].position = '19,30';
  f.state.players[2].position = '16,4';
  f.state.players[5].position = '32,9';
  f.act(0, 'end');
  f.act(1, 'roll');
  f.act(1, 'room', { option: 'EAST' });
  f.act(1, 'end');
  f.act(2, 'roll');
  f.act(2, 'room', { option: 'routing' });
  assert.equal(f.view(3).routing, 'B');
  assert.deepEqual(f.view(3).lights.tiles, [...board.spotlight.EAST]);
  assert.equal(f.view(3).players[5].position, '32,9');
  f.conference();
  for (const phase of ['discussion', 'voting', 'testimony']) {
    assert.equal(f.view(3).phase, phase);
    assert.equal(f.view(3).lights.turnsRemaining, 1);
    assert.equal(f.view(3).players[5].position, '32,9');
    f.countdown();
  }
  assert.equal(f.view(3).lights.turnsRemaining, 1);
  f.countdown(); // A timed-out turn consumes the last turn of light.
  assert.equal(f.view(3).lights, null);
  assert.equal(f.view(3).players[5].position, undefined);
});

test('conference clocks, secret voting, priority testimony, allowed repeats and witnesses without evidence', () => {
  const f = fixture();
  f.start();
  assert.equal(f.state.deadline, 2000 + TURN_MS);
  assert.equal(advanceClock(f.state, f.state.deadline - 1), false);
  f.countdown();
  assert.equal(f.state.turn, 1);
  grantClues(f.state, 1, 2);
  f.conference();
  assert.equal(f.state.rounds, 6);
  assert.equal(f.state.deadline, 2000 + CONFERENCE.discussion);
  f.act(0, 'chat', { text: 'My opinion.' });
  const before = f.state.deadline;
  f.countdown();
  assert.equal(f.state.deadline, before + CONFERENCE.voting);
  const target = f.state.players[1].id;
  f.act(0, 'vote', { target });
  assert.throws(() => f.act(0, 'vote', { target }), /another vote/);
  assert.equal(f.view(1).conference.voted, false);
  assert.equal('votes' in f.view(1).conference, false);
  const votingDeadline = f.state.deadline;
  f.countdown();
  assert.equal(f.state.deadline, votingDeadline + CONFERENCE.testimony);
  const choices = f.view(1).me.testimonyChoices;
  assert.equal(choices.length, 2);
  assert.equal('testimonyChoices' in f.view(0).me, false);
  f.act(1, 'testify', { text: choices[0].text });
  assert.equal(f.state.turn, 0);
  for (const run of [1, 2]) {
    f.conference();
    f.countdown();
    f.act(0, 'vote', { target });
    f.countdown();
    assert.deepEqual(f.view(1).me.testimonyChoices, run === 1 ? choices.slice(1) : choices);
    f.countdown();
  }
  assert.deepEqual(f.view(0).publicCase.testimony.map(x => x.text), [choices[0].text, choices[1].text, choices[0].text]);
  f.conference();
  f.countdown();
  f.act(0, 'vote', { target: f.state.players[3].id });
  f.countdown();
  assert.deepEqual(f.view(3).me.testimonyChoices, []);
  f.countdown();
  assert.equal(f.view(0).publicCase.testimony.length, 3);
});

test('filings require three clues and Casino Floor, resolve secretly in order, and stop on first correct case', () => {
  const f = fixture();
  f.start();
  const { state } = f;
  const solution = state.solution;
  const wrong = { ...solution, weapon: LAB.weapons.find(w => w !== solution.weapon) };
  for (let i = 0; i < 6; i++) grantClues(state, i, i === 4 ? 2 : 3);
  state.players[5].position = '19,14';
  assert.throws(() => f.act(0, 'accuse', solution), /cannot file/);
  f.conference();
  assert.equal(f.view(4).me.canAccuse, false);
  assert.equal(f.view(5).me.canAccuse, false);
  const outsider = f.view(4);
  f.act(0, 'accuse', { ...wrong, who: state.players[1].character });
  assert.equal(state.queue[0].theory.who, solution.who);
  f.act(1, 'accuse', wrong);
  assert.throws(() => f.act(1, 'accuse', solution), /cannot file/);
  assert.deepEqual(f.view(4), outsider);
  f.countdown();
  f.act(2, 'accuse', solution);
  f.act(3, 'accuse', wrong);
  const rolls = [1, 5];
  f.countdown({ die: () => rolls.shift(), random: zero });
  assert.equal(state.phase, 'finished');
  assert.equal(state.result.player, state.players[2].id);
  assert.equal(f.view(4).round, CONFERENCE.rounds);
  assert.equal(state.players[0].hand.length, 0);
  assert.equal(state.players[3].failed, false);
  assert.deepEqual(state.testimony, []);
  assert.equal(state.queue.length, 0);
  assert.deepEqual(f.view(4).publicCase.hands, [{ player: state.players[1].id, cards: state.players[1].hand }]);
  assert.equal(f.view(4).me.feedback, null);
  f.act(0, 'rematch');
  assert.equal(f.view(0).phase, 'lobby');
  assert.ok(f.view(0).players.every(p => !p.ready));
  assert.equal('role' in f.view(0).me, false);
});

test('Cover Your Tracks can win with the Killer identity locked by the server', () => {
  const f = fixture();
  f.start();
  grantClues(f.state, 0);
  f.conference();
  const { weapon, room } = f.state.solution;
  f.act(0, 'accuse', { weapon, room });
  f.countdown();
  f.countdown();
  assert.equal(f.state.result.role, 'Killer');
  assert.equal(f.state.result.player, f.state.players[0].id);
});

test('the same identity recovers its seat and outsiders cannot read or act', () => {
  const f = fixture();
  f.start();
  assert.equal(joinMatch(f.state, { ...identities[1], name: 'New handle' }), false);
  assert.equal(f.view(1).me.id, f.state.players[1].id);
  assert.throws(() => joinMatch(f.state, identities[8]), /already started/);
  assert.throws(() => f.view(8), /Join this lobby/);
  assert.throws(() => f.act(8, 'roll'), /Join this lobby/);
});

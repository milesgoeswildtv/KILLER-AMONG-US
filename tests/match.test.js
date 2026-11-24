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
  const view = seat => viewMatch(state, identities[seat], config, graph);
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
  state.players[seat].position = '16,13';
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

test('all 256 evidence selections resolve uniquely for each of 576 historical solutions', () => {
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
  assert.deepEqual([board.publicMap.width, board.publicMap.height], [29, 27]);
  assert.deepEqual(board.routes('8,4', 2, 'A', true)['7,4'], ['7,4']);
  assert.equal(board.routes('8,4', 2, 'A', true)['6,4'], undefined);
  assert.equal(board.routes('8,4', 1, 'B', true)['7,4'], undefined);
  assert.deepEqual(board.routes('5,7', 1, 'B', true)['5,6'], ['5,6']);
  const routes = board.routes('10,10', 2, 'A', true, new Set(['11,10']));
  assert.equal(routes['11,10'], undefined);
  assert.deepEqual(routes['12,10'], ['11,10', '12,10']);
  assert.equal(routes['13,10'], undefined);
  assert.deepEqual(board.routes('5,4', 1, 'A', true)['26,24'], ['26,24']);
  assert.equal(board.routes('5,4', 1, 'A', false)['26,24'], undefined);
  assert.deepEqual(board.routes('26,4', 1, 'A', true)['5,24'], ['5,24']);
  for (const before of ['16,11', '19,14', '16,17', '12,14']) for (const side of ['A', 'B']) {
    assert.ok(Object.keys(board.routes(before, 1, side, false)).some(cell => board.roomAt(cell) === 'casino'));
  }
  const walled = makeBoard({ ...LAB.map, walls: [[10, 10, 11, 10]] });
  assert.equal(walled.routes('10,10', 1, 'A', true)['11,10'], undefined);
});

test('rolls, movement paths, turn ownership and stale commands are checked server-side', () => {
  const f = fixture();
  f.start();
  assert.throws(() => f.act(1, 'roll'), /cannot roll/);
  assert.throws(() => f.act(0, 'move', { to: '16,12' }), /unavailable/);
  f.act(0, 'roll');
  assert.equal(f.view(0).me.die, 6);
  assert.equal(f.view(1).me.die, null);
  assert.throws(() => f.act(0, 'roll'), /cannot roll/);
  assert.throws(() => f.act(0, 'end', { seq: -1 }), /advanced/);
  assert.throws(() => f.act(0, 'move', { to: '29,27' }), /legal destination/);
  const target = Object.keys(f.view(0).me.routes)[0];
  f.act(0, 'move', { to: target, path: ['29,27'] });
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
  p.position = '16,13';
  assert.throws(() => f.act(0, 'room', { option: 'search' }), /unavailable/);
});

test('Control Room failures are private and both global switches work', () => {
  const f = fixture();
  f.start();
  f.state.players[0].position = '16,4';
  f.act(0, 'roll');
  const outside = f.view(1);
  f.act(0, 'room', { option: 'routing' }, { die: () => 2 });
  assert.deepEqual(f.view(1), outside);
  for (const option of ['routing', 'passages', 'passages']) {
    f.cycle();
    f.act(0, 'roll');
    f.act(0, 'room', { option });
    if (option === 'routing') assert.equal(f.view(1).routing, 'B');
    if (f.view(1).round === 3) assert.equal(f.view(1).passageOpen, false);
  }
  assert.equal(f.view(1).passageOpen, true);
});

test('fog uses six legal spaces, same-room visibility, and keeps hidden locations out of conference views', () => {
  assert.equal(board.visible('10,10', '16,10', 'A'), true);
  assert.equal(board.visible('10,10', '17,10', 'A'), false);
  assert.equal(board.visible('10,4', '7,4', 'B'), false);
  assert.equal(board.visible('10,4', '7,4', 'A'), true);
  assert.equal(board.visible('2,2', '7,6', 'A'), true);
  assert.equal(board.visible('5,4', '26,24', 'A'), false);
  const f = fixture();
  f.start();
  f.state.players[1].position = '26,24';
  assert.equal('position' in f.view(0).players[1], false);
  f.conference();
  assert.equal('position' in f.view(0).players[1], false);
  assert.equal(f.view(0).players.length, 6);
});

test('spotlight activates private rolls, exposes mapped corridor occupants, replaces wings, and expires', () => {
  const map = { ...LAB.map, spotlights: { WEST: [[[10, 4]], [[10, 24]]], EAST: [[[21, 4]], [[21, 24]]] } };
  const f = fixture(6, { ...LAB, map, spotlightTurns: 6 });
  f.start();
  f.state.players[0].position = '16,24';
  f.state.players[1].position = '10,4';
  f.state.players[2].position = '21,4';
  f.act(0, 'roll');
  f.act(0, 'room', { option: 'WEST' }, { die: () => 5 });
  assert.equal(f.view(3).lights, null);
  f.cycle();
  f.act(0, 'roll');
  f.act(0, 'room', { option: 'WEST' });
  assert.equal(f.view(3).players[1].position, '10,4');
  assert.equal(f.view(3).players[2].position, undefined);
  for (const seat of [0, 1, 2]) f.act(seat, 'end');
  f.state.players[3].position = '16,25';
  f.act(3, 'roll');
  f.act(3, 'room', { option: 'EAST' });
  assert.equal(f.view(4).lights.wing, 'EAST');
  assert.equal(f.view(4).players[1].position, undefined);
  assert.equal(f.view(4).players[2].position, '21,4');
  for (const seat of [3, 4, 5, 0, 1]) f.act(seat, 'end');
  assert.equal(f.view(4).lights.wing, 'EAST');
  f.act(2, 'end');
  assert.equal(f.view(4).lights, null);
  assert.equal(f.view(4).players[2].position, undefined);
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
  state.players[5].position = '16,11';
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

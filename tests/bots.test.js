import assert from 'node:assert/strict';
import test from 'node:test';
import { makeBoard } from '../server/board.js';
import { advanceMatch, matchAlarmAt, nextBotAt } from '../server/bots.js';
import { DOMAINS, LAB, MIN_PLAYERS } from '../server/config.js';
import { inferObservedCase } from '../server/evidence.js';
import { applyAction, createMatch, joinMatch, viewMatch } from '../server/match.js';

const board = makeBoard(LAB.map);

function fixture() {
  let rand = 41;
  const random = max => {
    rand = (Math.imul(rand, 1664525) + 1013904223) >>> 0;
    return rand % max;
  };
  const rules = { die: () => random(6) + 1, random };
  const host = { subject: 'player-host', name: 'Host' };
  const state = createMatch('ABCDEF', host);
  function command(identity, action, fields = {}, now = 5000, rng = rules) {
    const who = state.players.find(p => p.subject === identity.subject);
    return applyAction(state, identity.subject, { action, seq: who.seq, epoch: state.epoch, ...fields }, LAB, board, now, rng);
  }
  return { state, host, command, rules };
}

test('only the host can add or remove ready bots and humans can take lobby seats', () => {
  const { state, host, command } = fixture();
  const guest = { subject: 'player-guest' };
  joinMatch(state, guest);
  assert.throws(() => command(guest, 'fillBots'), /Only the lobby host/);
  command(host, 'fillBots');
  command(host, 'fillBots');
  assert.equal(state.players.length, MIN_PLAYERS);
  assert.equal(state.players.filter(p => p.bot && p.ready).length, 4);
  assert.equal(viewMatch(state, guest, LAB, board).players.every(p => !('subject' in p)), true);
  for (let i = 0; i < 3; i++) joinMatch(state, { subject: 'new-' + i });
  assert.equal(state.players.length, 8);
  assert.equal(state.players.filter(p => p.bot).length, 3);
  command(host, 'removeBots');
  assert.equal(state.players.length, 5);
  command(host, 'fillBots');
  command(host, 'leave');
  assert.equal(state.host, guest.subject);
});

test('bot turns run only at their scheduled time and consume the same movement and search actions', () => {
  const { state, host, command } = fixture();
  command(host, 'fillBots');
  command(host, 'ready', { ready: true });
  command(host, 'start');
  assert.throws(() => command(host, 'removeBots'), /Only the lobby host/);
  command(host, 'end');
  const bot = state.players[state.turn];
  bot.position = '5,4';
  const scheduled = matchAlarmAt(state);
  assert.equal(scheduled, nextBotAt(state));
  assert.equal(advanceMatch(state, LAB, board, scheduled - 1), false);
  assert.equal(advanceMatch(state, LAB, board, scheduled, { die: () => 6, random: () => 0 }), true);
  assert.equal(Object.keys(bot.found).length, 1);
  assert.equal(bot.position, '5,4');
  assert.notEqual(state.players[state.turn], bot);
});

test('a Killer bot excludes its hidden hand from deduction even if a caller adds cards', () => {
  const { state, host, command } = fixture();
  command(host, 'fillBots');
  command(host, 'ready', { ready: true });
  command(host, 'start', {}, 5000, { random: max => max === 6 ? 1 : 0 });
  const killer = state.players.find(player => player.role === 'Killer');
  assert.ok(killer.bot);
  const view = viewMatch(state, killer, LAB, board);
  assert.deepEqual(view.me.hand, [null, null, null]);
  assert.equal(inferObservedCase(view), null);
  view.me.hand = view.pools.weapon.filter(w => w !== state.solution.weapon).map(name => ({ type: 'Weapon', name }));
  view.me.hand.push(...view.pools.room.filter(r => r !== state.solution.room).map(name => ({ type: 'Room', name })));
  assert.equal(inferObservedCase(view), null);
  view.me.evidence = DOMAINS.map(id => ({ text: state.library[id].A.text }));
  assert.deepEqual(inferObservedCase(view), state.solution);
});

test('a solo lobby reaches a complete match with bots, including real votes and testimony', () => {
  const { state, host, command, rules } = fixture();
  command(host, 'fillBots');
  command(host, 'ready', { ready: true });
  command(host, 'start');
  let voted = false;
  let testified = false;
  for (let count = 0; count < 2000 && state.phase !== 'finished'; count++) {
    const time = matchAlarmAt(state);
    if (state.phase === 'turn' && !state.players[state.turn].bot) {
      command(host, 'end', {}, state.deadline - 1);
    } else {
      assert.equal(advanceMatch(state, LAB, board, time, rules), true);
    }
    if (state.phase === 'voting' && Object.keys(state.conference.votes).length) voted = true;
    if (state.testimony.length) testified = true;
  }
  assert.ok(voted);
  assert.ok(testified);
  assert.equal(state.phase, 'finished');
  assert.ok(state.players.find(player => player.id === state.result.player).bot);
});

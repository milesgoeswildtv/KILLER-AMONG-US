import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { makeBoard } from '../server/board.js';
import { LAB } from '../server/config.js';
import { applyAction, createMatch, viewMatch } from '../server/match.js';
import { handlePieceSettings, piecePlayerId, PieceRegistry } from '../server/pieces.js';

function locker(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  return new PieceRegistry({
    sql: { exec(query, ...values) {
      const rows = db.prepare(query).all(...values);
      return { toArray: () => rows };
    } },
    transactionSync(fn) {
      db.exec('BEGIN');
      try {
        const result = fn();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  });
}

test('piece codes bind one person and can be redeemed exactly once under concurrent requests', async t => {
  const registry = locker(t);
  const recipient = await piecePlayerId('real-subject');
  const other = await piecePlayerId('another-subject');
  assert.match(recipient, /^KAU-[A-F0-9]{32}$/);
  assert.notEqual(recipient, other);
  const first = await registry.issue(recipient, 'sam');
  assert.match(first.data.code, /^KMA0-(?:[A-Z0-9]{4}-){2}[A-Z0-9]{4}$/);
  assert.equal((await registry.issue(recipient, 'kass')).status, 409);
  const latest = await registry.issue(recipient, 'sam');
  assert.notEqual(latest.data.code, first.data.code);
  assert.equal((await registry.redeem(recipient, first.data.code)).status, 400);
  assert.equal((await registry.redeem(other, latest.data.code)).status, 400);
  assert.equal(registry.get(other), null);
  const attempts = await Promise.all([
    registry.redeem(recipient, latest.data.code.toLowerCase()),
    registry.redeem(recipient, latest.data.code),
  ]);
  assert.deepEqual(attempts.map(a => a.status).sort(), [200, 400]);
  assert.deepEqual(registry.get(recipient), { piece: 'sam', equipped: true });
  assert.equal((await registry.issue(other, 'sam')).status, 409);
  assert.equal(registry.equip(other, true).status, 403);
  assert.deepEqual(registry.equipped([recipient, other]), [{ player: recipient, piece: 'sam' }]);
  registry.equip(recipient, false);
  assert.deepEqual(registry.equipped([recipient, other]), []);
});

test('invalid piece code attempts are limited per account', async t => {
  const registry = locker(t);
  for (let i = 0; i < 8; i++) assert.equal((await registry.redeem('account-one', 'KMA0-AAAA-BBBB-CCCC')).status, 400);
  assert.equal((await registry.redeem('account-one', 'KMA0-AAAA-BBBB-CCCC')).status, 429);
  assert.equal((await registry.redeem('account-two', 'KMA0-AAAA-BBBB-CCCC')).status, 400);
});

test('only the configured hosted administrator can issue a new code', async () => {
  const admin = { subject: 'configured-admin' };
  const guest = { subject: 'guest' };
  const receiver = await piecePlayerId(guest.subject);
  let issued = 0;
  const env = {
    PIECE_ADMIN_PLAYER_ID: await piecePlayerId(admin.subject),
    IDENTITY: {
      getByName: () => ({
        issuePiece: async (player, piece) => {
          issued++;
          assert.equal(player, receiver);
          assert.equal(piece, 'sam');
          return { status: 200, data: { code: 'KMA0-ABCD-EFGH-JKLM' } };
        },
      }),
    },
  };
  const request = new Request('https://game.example/api/settings/issue', { method: 'POST' });
  const settings = actor => handlePieceSettings(request, env, actor, false, '/api/settings/issue',
    async () => ({ player: receiver, piece: 'sam' }));
  assert.equal((await settings(guest)).status, 403);
  assert.equal(issued, 0);
  assert.equal((await settings(admin)).status, 200);
  assert.equal(issued, 1);
});

test('the match uses only server grants and reserves assigned pieces for eligible human seats', () => {
  const board = makeBoard(LAB.map);
  const host = { subject: 'host', name: 'Host' };
  const state = createMatch('ABCDEF', host);
  const random = () => 0;
  const act = (action, fields = {}, equipped) => {
    const me = state.players[0];
    applyAction(state, host.subject, { action, seq: me.seq, epoch: state.epoch, ...fields }, LAB, board, 100,
      { random, equipped });
  };
  act('fillBots');
  act('ready', { ready: true });
  act('start', { piece: 'Kass' }, { host: 'Sam', [state.players[1].subject]: 'Kass' });
  const players = viewMatch(state, host, LAB, board).players;
  assert.equal(state.players[0].character, 'Sam');
  assert.equal(players[0].piece, LAB.pieces.Sam);
  assert.equal(players.filter(p => p.piece).length, 1);
  assert.equal(state.players.filter(p => p.character === 'Sam').length, 1);
});

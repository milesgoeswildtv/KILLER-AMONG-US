import assert from 'node:assert/strict';
import test from 'node:test';
import { completedEvents, economyEnabled, economyRequest } from '../server/network-economy.js';

const player = 'ab120000-0000-4000-8000-000000000001';
const matchId = 'ab120000-0000-4000-8000-000000000002';
const env = { NETWORK_ECONOMY_ENABLED: 'true', NETWORK_ECONOMY_URL: 'https://network.invalid/functions/v1/economy-gateway',
  NETWORK_ECONOMY_KEY: 'only-used-to-verify-the-server-request' };
const record = { mode: 'lockdown-v3', state: { phase: 'finished', matchId, players: [
  { subject: player, escaped: true }, { subject: matchId, bot: true }, { subject: 'local:fake' },
] } };

test('only finished authoritative hosted matches produce events for verified, non-bot players', () => {
  const now = Date.now();
  assert.deepEqual(completedEvents({ ...record, local: true }, now), []);
  assert.deepEqual(completedEvents({ ...record, state: { ...record.state, phase: 'playing' } }, now), []);
  const events = completedEvents(record, now);
  assert.deepEqual(events.map(event => event.event.code), ['match_completed', 'survivor_escaped']);
  assert.ok(events.every(event => event.player === player && event.event.reference === matchId &&
    event.event.occurred_at === new Date(now).toISOString() && event.event.context.outcome === 'escaped'));
});

test('network economy is opt-in and server requests bind the verified account', async () => {
  assert.equal(economyEnabled({ ...env, NETWORK_ECONOMY_ENABLED: 'false' }), false);
  assert.equal(economyEnabled({ ...env, NETWORK_ECONOMY_URL: 'http://unsafe.invalid/functions/v1/economy-gateway' }), false);
  const result = await economyRequest(env, player, 'snapshot', { player: 'spoofed' }, async (url, options) => {
    assert.equal(url, env.NETWORK_ECONOMY_URL);
    assert.equal(options.headers['x-crashout-economy-key'], env.NETWORK_ECONOMY_KEY);
    assert.equal(options.redirect, 'error');
    assert.deepEqual(JSON.parse(options.body), { player, experience: 'killer-among-us', action: 'snapshot' });
    return Response.json({ ok: true });
  });
  assert.equal(result.status, 200);
});

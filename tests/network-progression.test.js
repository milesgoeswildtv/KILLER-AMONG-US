import assert from 'node:assert/strict';
import test from 'node:test';
import { deliverProgressionEvent, lockdownProgressionEvents, progressionEndpoint, progressionEvents } from '../server/network-progression.js';

const uuid = n => '00000000-0000-4000-8000-' + n.toString().padStart(12, '0');
function state() {
  const now = Date.now() / 1000;
  return {
    phase: 'finished', matchId: uuid(5), startedAt: now - 100, endedAt: now,
    rules: { blackout: true, reconnect: 15 }, winner: 'Survivors',
    players: [
      { subject: uuid(1), role: 'Killer', seenAt: now },
      { subject: uuid(2), role: 'Survivor', seenAt: now, health: 'ESCAPED' },
      { subject: uuid(3), role: 'Survivor', seenAt: now, health: 'DEAD' },
      { subject: uuid(4), role: 'Survivor', seenAt: now - 30 },
      { subject: uuid(7), role: 'Survivor', seenAt: now, bot: true },
      { subject: 'local:session', role: 'Survivor', seenAt: now },
    ],
  };
}
test('projects authoritative terminal facts with stable match-specific identity', () => {
  const match = state();
  const events = progressionEvents(match);
  assert.deepEqual(progressionEvents(structuredClone(match)), events);
  assert.equal(new Set(events.map(event => event.id)).size, events.length);
  assert.deepEqual(new Set(events.map(event => event.player)), new Set([uuid(1), uuid(2), uuid(3)]));
  assert.equal(events.filter(event => event.type.endsWith('survivor_escaped')).length, 1);
  assert.equal(events.filter(event => event.type.endsWith('match_lost'))[0].player, uuid(1));
  const rematch = progressionEvents({ ...match, matchId: uuid(6) });
  assert.ok(rematch.every(event => !events.some(original => original.id === event.id)));
});
test('suppresses live results, abandoned matches, short matches and local training', () => {
  const match = state();
  assert.deepEqual(progressionEvents({ ...match, phase: 'active' }), []);
  assert.deepEqual(progressionEvents({ ...match, startedAt: match.endedAt - 40 }), []);
  assert.deepEqual(progressionEvents({ ...match, winner: null }), []);
  assert.deepEqual(progressionEvents({ ...match, players: match.players.slice(0, 2) }), []);
  assert.equal(progressionEndpoint({ NETWORK_PROGRESSION_URL: 'https://example.test' }), null);
  assert.equal(progressionEndpoint({ NETWORK_PROGRESSION_ENABLED: 'true', NETWORK_PROGRESSION_ADAPTER_KEY: 'key',
    NETWORK_PROGRESSION_URL: 'http://example.test' }), null);
});
test('production sends progression events only from the configured match mode', () => {
  const env = { NETWORK_PROGRESSION_ENABLED: 'true', NETWORK_PROGRESSION_ADAPTER_KEY: 'key',
    NETWORK_PROGRESSION_URL: 'https://example.test/events', NETWORK_PROGRESSION_MODE: 'lockdown-v3' };
  assert.equal(progressionEndpoint(env, 'lockdown-v3').href, env.NETWORK_PROGRESSION_URL);
  assert.equal(progressionEndpoint(env, 'blackout'), null);
});
test('delivers server credentials and retries transient errors', async () => {
  const [event] = progressionEvents(state());
  const url = new URL('https://example.test/events');
  assert.equal(await deliverProgressionEvent(url, 'key', event, async (target, request) => {
    assert.equal(target, url);
    assert.equal(request.headers['x-crashout-adapter-key'], 'key');
    assert.equal(request.redirect, 'manual');
    assert.deepEqual(JSON.parse(request.body), event);
    return new Response(null, { status: 200 });
  }), 'delivered');
  assert.equal(await deliverProgressionEvent(url, 'key', event, async () => new Response(null, { status: 429 })), 'retry');
  assert.equal(await deliverProgressionEvent(url, 'key', event, async () => new Response(null, { status: 503 })), 'retry');
  assert.equal(await deliverProgressionEvent(url, 'key', event, async () => new Response(null, { status: 403 })), 'rejected:403');
  assert.equal(await deliverProgressionEvent(url, 'key', event, async () =>
    Response.redirect('https://another-origin.example/', 302)), 'rejected:302');
});

test('LOCKDOWN only sends completion for active verified participants', () => {
  const match = state();
  const now = Date.now();
  const finished = { ...match, finishReason: 'resolved', startedAt: now - 120_000, finishedAt: now };
  const seen = new Map([[uuid(1), now], [uuid(2), now], [uuid(3), now - 10_000], [uuid(4), now - 60_000], [uuid(7), now]]);
  const events = lockdownProgressionEvents(finished, seen);
  assert.deepEqual(events.map(entry => entry.player), [uuid(1), uuid(2), uuid(3)]);
  assert.ok(events.every(entry => entry.type === 'killer-among-us.match_completed' && entry.metadata.mode === 'lockdown-v3'));
  assert.deepEqual(lockdownProgressionEvents({ ...finished, finishReason: 'abandoned' }, seen), []);
  assert.deepEqual(lockdownProgressionEvents(finished, new Map()), []);
});

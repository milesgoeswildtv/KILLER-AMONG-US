import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

const base = process.env.KAU_BASE_URL ?? 'http://127.0.0.1:8787';
const realtime = '/realtime/api/';

function post(path, { cookie, token, data = {}, origin = base } = {}) {
  return fetch(base + path, {
    method: 'POST', body: JSON.stringify(data),
    headers: {
      origin, 'content-type': 'application/json',
      ...(cookie && { cookie }), ...(token && { authorization: 'Bearer ' + token }),
    },
  });
}

async function check(response, status) {
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}

async function signIn(cookie) {
  const response = await post('/api/auth/local', { cookie });
  assert.equal(response.status, 204);
  return response.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
}

test('the hosted High FPS path preserves the existing game and supports six authenticated seats', async () => {
  const legacy = await fetch(base + '/');
  assert.equal(legacy.status, 200);
  assert.equal((await fetch(base + '/api/health')).status, 200);
  const redirect = await fetch(base + '/realtime?code=ABCD23', { redirect: 'manual' });
  assert.equal(new URL(redirect.headers.get('location'), base).pathname, '/realtime/');
  assert.equal(new URL(redirect.headers.get('location'), base).search, '?code=ABCD23');
  const page = await fetch(base + '/realtime/');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.doesNotMatch(html, /Display name|id="name"/i);
  assert.match(html, /Sign in with CrashØut NetwØrk/);
  const script = html.match(/src="(\/realtime\/assets\/index-[^"]+\.js)"/)?.[1];
  assert.ok(script);
  assert.equal((await fetch(base + script)).status, 200);

  const { roster, auth } = await check(await fetch(base + realtime + 'roster'), 200);
  assert.equal(roster.length, 12);
  assert.equal(auth.player, null);
  await check(await post(realtime + 'create'), 401);
  const cookies = await Promise.all(Array.from({ length: 6 }, () => signIn()));
  await check(await post(realtime + 'create', { cookie: cookies[0], origin: 'https://example.com' }), 403);
  const host = await check(await post(realtime + 'create', { cookie: cookies[0], data: { name: 'Untrusted name' } }), 201);
  assert.match(host.state.seats[0].name, /^Desk /);
  const join = (cookie, code = host.state.code) => post(realtime + 'join', { cookie, data: { code } });
  const seats = [host, ...await Promise.all(cookies.slice(1).map(async cookie => check(await join(cookie), 201)))];
  const sync = (index, data, cookie = cookies[index]) =>
    post(realtime + 'sync', { cookie, token: seats[index].token, data });

  await check(await sync(0, {}, cookies[1]), 401);
  const outsider = await signIn();
  await check(await join(outsider), 409);
  const another = await check(await post(realtime + 'create', { cookie: outsider }), 201);
  assert.notEqual(another.state.code, host.state.code);
  assert.equal(another.state.seats.length, 1);
  await check(await post(realtime + 'leave', { cookie: outsider, token: another.token }), 200);
  await check(await join(outsider, another.state.code), 404);

  const lobbyCommand = (index, command) => sync(index, { matchId: host.state.matchId, command });
  await check(await lobbyCommand(0, { act: 'choose', character: roster[0].id }), 200);
  assert.match((await check(await lobbyCommand(1, { act: 'choose', character: roster[0].id }), 200)).notice, /already selected/i);
  await Promise.all(seats.slice(1).map(async (_, index) =>
    check(await lobbyCommand(index + 1, { act: 'choose', character: roster[index + 1].id }), 200)));
  await Promise.all(seats.map(async (_, index) => check(await lobbyCommand(index, { act: 'ready', ready: true }), 200)));
  const { state: loading } = await check(await lobbyCommand(0, { act: 'start' }), 200);
  assert.equal(loading.phase, 'loading');
  assert.ok(loading.seats.every(seat => !('role' in seat) && !('subject' in seat)));
  await wait(3200);
  const initial = await Promise.all(seats.map(async (_, index) => (await check(await sync(index, {}), 200)).state));
  const killerId = initial.find(state => state.me.role === 'Killer').me.id;
  assert.ok(initial.every(state => state.phase === 'active' && state.revealed === killerId && state.killer.id === killerId));
  assert.equal(initial.filter(state => state.me.role === 'Killer').length, 1);
  assert.equal(new Set(initial.map(state => state.me.x + ',' + state.me.z)).size, 6);
  assert.ok(initial.every(state => state.roster.every(seat => !('role' in seat)) && !('submissions' in state)));

  const move = (index, seq) => sync(index, {
    matchId: loading.matchId, input: { seq, x: 0, z: 1, yaw: 0, aim: null, sprint: false },
  });
  for (let seq = 1; seq <= 5; seq++) {
    await Promise.all(seats.map(async (_, index) => check(await move(index, seq), 200)));
    await wait(85);
  }
  const moved = await Promise.all(seats.map(async (_, index) => (await check(await sync(index, {}), 200)).state));
  assert.ok(moved.some((state, index) => Math.hypot(state.me.x - initial[index].me.x, state.me.z - initial[index].me.z) > .1));
  assert.ok(moved.every((state, index) => state.me.hp === initial[index].me.hp && state.deadline === initial[index].deadline));

  const replacement = await signIn(cookies[1]);
  const rejoined = await check(await join(replacement), 201);
  assert.equal(rejoined.token, seats[1].token);
  assert.equal(rejoined.state.meId, initial[1].meId);
  assert.equal(rejoined.state.me.role, initial[1].me.role);
  assert.equal(rejoined.state.deadline, initial[1].deadline);
  await check(await post(realtime + 'leave', { cookie: replacement, token: rejoined.token }), 409);
});

test('a signed-in host can start a match with five playable bots', async () => {
  const cookie = await signIn();
  const { token, state: lobby } = await check(await post(realtime + 'create', { cookie }), 201);
  const sync = async (matchId, command) => check(await post(realtime + 'sync', { cookie, token, data: { matchId, command } }), 200);
  const { state: filled } = await sync(lobby.matchId, { act: 'fillBots' });
  const bots = filled.seats.filter(seat => seat.bot && seat.ready && seat.connected);
  assert.equal(bots.length, 5);
  await sync(lobby.matchId, { act: 'choose', character: bots[0].character });
  await sync(lobby.matchId, { act: 'ready', ready: true });
  const { state: loading } = await sync(lobby.matchId, { act: 'start' });
  assert.equal(loading.phase, 'loading');
  await wait(3200);
  const { state: active } = await sync(loading.matchId);
  assert.equal(active.phase, 'active');
  assert.equal(active.revealed, active.killer.id);
  assert.ok(active.roster.every(player => !('role' in player)));
});

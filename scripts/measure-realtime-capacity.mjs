import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const rooms = Number(process.argv[2] || 1);
const seconds = Number(process.argv[3] || 16);
const base = new URL(process.env.KAU_BASE_URL || 'http://127.0.0.1:8787');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Use a local Worker with LOCAL_PLAY enabled.');
assert.ok(Number.isInteger(rooms) && rooms >= 1 && rooms <= 2);
assert.ok(Number.isInteger(seconds) && seconds >= 4 && seconds <= 60 && seconds % 2 === 0);

const rateMs = 80;
const joins = [];
const sockets = [];
let frames = 0;
const percentile = (values, p) => values.toSorted((a, b) => a - b)[Math.ceil(values.length * p) - 1];
const round = value => Math.round(value * 100) / 100;

async function post(path, data = {}, actor) {
  const body = JSON.stringify(data);
  const start = performance.now();
  const response = await fetch(new URL(path, base), {
    method: 'POST', body, signal: AbortSignal.timeout(10000),
    headers: {
      origin: base.origin, 'content-type': 'application/json',
      ...(actor && { cookie: actor.cookie }), ...(actor?.token && { authorization: 'Bearer ' + actor.token }),
    },
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  const elapsed = performance.now() - start;
  if (!response.ok) throw Error(path + ' ' + response.status + ' ' + bytes.toString().slice(0, 150));
  return { elapsed, json: bytes.length ? JSON.parse(bytes) : {}, sent: Buffer.byteLength(body), received: bytes.length,
    cookie: response.headers.getSetCookie().map(c => c.split(';')[0]).join('; ') };
}

async function connect(actor) {
  const url = new URL('/realtime/api/events', base);
  url.protocol = 'ws:';
  const socket = new WebSocket(url, { protocols: ['hq-v1', actor.token], headers: { origin: base.origin, cookie: actor.cookie } });
  sockets.push(socket);
  socket.addEventListener('message', () => frames++);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('HQ subscription timed out')), 5000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(Error('HQ subscription failed')); }, { once: true });
  });
}

const sync = (actor, data = {}) => post('/realtime/api/sync', { matchId: actor.matchId, ...data }, actor);
async function command(actor, cmd) {
  const { json } = await sync(actor, { command: cmd });
  assert.ok(!json.notice, json.notice);
  return json.state;
}
async function createRoom(roster) {
  const actors = await Promise.all(Array.from({ length: 6 }, async () => ({ cookie: (await post('/api/auth/local')).cookie })));
  const { json: host } = await post('/realtime/api/create', {}, actors[0]);
  const joined = await Promise.all(actors.slice(1).map(actor => post('/realtime/api/join', { code: host.state.code }, actor)));
  joins.push(...joined.map(result => result.elapsed));
  [host, ...joined.map(result => result.json)].forEach((entry, i) => Object.assign(actors[i], {
    token: entry.token, matchId: entry.state.matchId,
  }));
  await Promise.all(actors.map(connect));
  for (const [i, actor] of actors.entries()) {
    await command(actor, { act: 'choose', character: roster[i].id });
    await command(actor, { act: 'ready', ready: true });
  }
  return actors;
}

try {
  const { roster } = await (await fetch(new URL('/realtime/api/roster', base))).json();
  const groups = await Promise.all(Array.from({ length: rooms }, () => createRoom(roster)));
  const actors = groups.flat();
  await delay(500);
  const initialFrames = frames;
  const idleStart = Date.now();
  await delay(11200);
  const idleEnd = Date.now(), idleFrames = frames - initialFrames;
  assert.equal(frames, initialFrames, 'Idle HQs should receive no notifications');
  await Promise.all(groups.map(async group => {
    const loading = await command(group[0], { act: 'start' });
    assert.equal(loading.phase, 'loading');
    for (const actor of group) actor.matchId = loading.matchId;
  }));
  sockets.forEach(socket => socket.close());
  await delay(3300);
  for (const actor of actors) assert.equal((await sync(actor)).json.state.phase, 'active');

  const starts = [], elapsed = [], errors = [];
  let sent = 0, received = 0, completedInWindow = 0;
  const activeStart = Date.now(), start = performance.now(), end = start + seconds * 1000;
  await Promise.all(actors.map(async (actor, index) => {
    let seq = 0;
    await delay(index * rateMs / actors.length);
    while (performance.now() < end) {
      const requestStart = performance.now();
      starts.push(requestStart);
      try {
        const r = await sync(actor, { input: { seq: ++seq, x: 0, z: seq % 50 < 25 ? 1 : -1, yaw: 0, aim: null, sprint: false } });
        sent += r.sent;
        received += r.received;
        assert.equal(r.json.state.phase, 'active');
        assert.equal(r.json.state.me.ack, seq);
        elapsed.push(r.elapsed);
        if (performance.now() <= end) completedInWindow++;
      } catch (error) { errors.push(error.message); }
      await delay(Math.max(12, rateMs - (performance.now() - requestStart)));
    }
  }));
  const target = actors.length * seconds * 1000 / rateMs;
  console.log(JSON.stringify({
    rooms, seats: actors.length, seconds, target, requests: starts.length,
    completed: elapsed.length, completedInWindow, missed: Math.max(0, target - completedInWindow),
    responseOver80ms: elapsed.filter(n => n > rateMs).length,
    p50Ms: round(percentile(elapsed, .5)), p95Ms: round(percentile(elapsed, .95)),
    joinCount: joins.length, joinP95Ms: round(percentile(joins, .95)),
    sentBodyBytes: sent, receivedBodyBytes: received, requestsPerSecond: round(starts.length / seconds),
    errors: errors.length, firstError: errors[0], idleFrames,
    idleStart, idleEnd, activeStart, activeEnd: activeStart + seconds * 1000,
  }, null, 2));
  if (errors.length) process.exitCode = 1;
} finally { sockets.forEach(socket => socket.close()); }

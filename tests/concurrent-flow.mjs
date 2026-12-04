import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { concurrentBoard as board, ENTRANCES, GATES, OBJECTIVES, paths } from '../server/lockdown/concurrent/geometry.js';

const base = process.env.KAU_BASE_URL || 'http://127.0.0.1:3012';
const output = process.env.KAU_ARTIFACTS || 'artifacts/concurrent';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('six actual Worker sessions power HQ, operate a tunnel gate and escape', { timeout: 205_000 }, async t => {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  const seats = await Promise.all(Array.from({ length: 6 }, () => browser.newContext({
    baseURL: base, viewport: { width: 1280, height: 800 }, extraHTTPHeaders: { Origin: base },
  })));
  async function api(i, path, data) {
    const result = data === undefined ? await seats[i].request.get(path) : await seats[i].request.post(path, { data });
    assert.ok(result.ok(), result.status() + ' ' + path + ': ' + (result.ok() ? '' : await result.text()));
    return result.status() === 204 ? null : result.json();
  }
  await Promise.all(seats.map((_,i) => api(i, '/api/auth/local', {})));
  const lobby = await api(0, '/api/lobbies', {});
  const endpoint = '/api/lobbies/' + lobby.code;
  const get = i => api(i, endpoint);
  const send = (i, view, action, target) => api(i, endpoint + '/action',
    { seq: view.me.seq, epoch: view.epoch, action, target });
  const getAll = () => Promise.all(seats.map((_,i) => get(i)));
  const lobbyViews = [lobby, ...await Promise.all(seats.slice(1).map((_,i) => api(i+1, endpoint + '/join', {})))];
  const ready = await Promise.all(lobbyViews.map((view,i) => api(i, endpoint + '/action', {
    action: 'ready', ready: true, seq: view.me.seq, epoch: view.epoch,
  })));
  const started = await send(0, ready[0], 'start');
  const acceleration = started.clock.refreshAt - started.clock.startedAt;
  assert.equal(acceleration, 12_000, 'Start the isolated test Worker entry point for this scenario.');
  const doors = [];
  const localGates = view => Object.fromEntries(view.gates.map(gate => [gate.id, gate]));
  const shortest = (view, destination) => {
    if (view.me.position === destination) return [];
    return paths(view.me.position, 140, tile => board.neighbors({ gates: localGates(view) }, view.me.floor,
      tile, room => view.doorStates[room] !== false)).get(destination);
  };

  async function move(i, destination, initial) {
    let state = initial ?? await get(i);
    let tries = 0;
    while (state.me.position !== destination) {
      assert.ok(++tries < 75, 'route never arrived at ' + destination);
      const path = shortest(state, destination);
      assert.ok(path?.length, 'no route from ' + state.me.position + ' to ' + destination);
      if (!state.me.resources.mp) {
        await pause(Math.max(40, state.clock.refreshAt - Date.now() + 40));
        state = await get(i);
        continue;
      }
      const target = path[Math.min(path.length, state.me.resources.mp) - 1];
      await send(i, state, 'move', target);
      do {
        await pause(125);
        state = await get(i);
      } while (state.me.moving);
      assert.equal(state.me.position, target);
    }
    return state;
  }

  const initial = await getAll();
  const stations = Object.entries(OBJECTIVES.generators);
  let best = { cost: Infinity };
  function assign(index, taken, cost) {
    if (index === stations.length) {
      if (cost < best.cost) best = { cost, seats: [...taken] };
      return;
    }
    for (let i = 0; i < seats.length; i++) if (!taken.includes(i)) {
      assign(index+1, [...taken,i], cost + shortest(initial[i], stations[index][1]).length);
    }
  }
  assign(0, [], 0);
  await Promise.all(stations.map(async ([id,tile], index) => {
    const seat = best.seats[index];
    let state = await move(seat, tile, initial[seat]);
    for (let n = 1; n <= 3; n++) {
      if (!state.me.resources.ap) {
        await pause(Math.max(40, state.clock.refreshAt - Date.now() + 40));
        state = await get(seat);
      }
      state = await send(seat, state, 'generator', id);
      assert.equal(state.generators[id].progress, n);
    }
  }));
  const powered = await getAll();
  assert.ok(powered.every(view => view.lights.powered.length === 4));
  assert.ok(powered.every(view => view.exits.A.eligible && !view.exits.B));
  assert.ok(powered.every(view => view.doorStates.control));
  assert.equal(new Set(powered.map(view => view.clock.shutdownAt)).size, 1);
  assert.equal(new Set(powered.map(view => view.clock.refreshAt)).size, 1);

  const visitor = best.seats[0];
  const start = ENTRANCES[0];
  const gate = GATES[0];
  let tunnel = await move(visitor, start.upper);
  tunnel = await send(visitor, tunnel, 'transition', start.id);
  assert.equal(tunnel.me.floor, 'B1');
  tunnel = await move(visitor, gate.switches[0], tunnel);
  while (!tunnel.me.resources.ap) {
    await pause(Math.max(40, tunnel.clock.refreshAt - Date.now() + 40));
    tunnel = await get(visitor);
  }
  tunnel = await send(visitor, tunnel, 'gate', gate.id);
  assert.equal(tunnel.gates.find(value => value.id === gate.id).state, 'closing');
  await pause(2_120);
  tunnel = await get(visitor);
  assert.equal(tunnel.gates.find(value => value.id === gate.id).state, 'closed');
  doors.push('closing', 'closed');
  assert.ok((await getAll()).filter(view => view.me.floor === 'L0').every(view => !view.gates.length));
  const page = await seats[visitor].newPage();
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  await page.goto('/?lobby=' + lobby.code);
  await page.locator('canvas[data-board-art="full"]').waitFor({ timeout: 42_000 });
  await page.screenshot({ path: output + '/underbelly-gate.png' });
  assert.deepEqual(problems, []);
  await page.close();
  tunnel = await move(visitor, start.lower);
  await send(visitor, tunnel, 'transition', start.id);

  const survivors = powered.flatMap((view, i) => view.me.role === 'Survivor' ? [i] : []);
  const arrival = await Promise.all(survivors.map(i => move(i, OBJECTIVES.exits.A)));
  // The center is exempt from the standard three-person occupancy cap.
  assert.ok(arrival.every(view => view.me.position === OBJECTIVES.exits.A));
  let opened = false;
  for (let round = 0; round < 4 && !opened; round++) {
    const views = await Promise.all(survivors.map(i => get(i)));
    for (const [j, view] of views.entries()) {
      if (!view.me.resources.ap) continue;
      const result = await send(survivors[j], view, 'extract', 'A');
      if (result.exits.A.open) { opened = true; break; }
    }
    if (!opened) await pause(Math.max(40, views[0].clock.refreshAt - Date.now() + 40));
  }
  assert.ok(opened);
  const beforeEscape = await Promise.all(survivors.map(i => get(i)));
  await Promise.all(survivors.map((i,j) => send(i, beforeEscape[j], 'escape', 'A')));
  const result = await getAll();
  assert.ok(result.every(view => view.phase === 'finished'));
  assert.ok(survivors.every(i => result[i].me.escaped));
  assert.ok(result.every(view => view.status === 'pre'));
  await writeFile(output + '/full-flow.json', JSON.stringify({ seats: 6, refreshMs: acceleration,
    stepMs: 70, graceMs: 90_000, generators: 4, gates: doors, underground: true, escaped: 5, earlyEscape: true,
    elapsedMs: Date.now() - started.clock.startedAt, pageErrors: problems }, null, 2));
});

import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { makeBoard } from '../server/board.js';
import { EXPANDED_MAP } from '../server/maps.js';
import { containerSites } from '../server/lockdown/containers.js';

const origin = process.env.KAU_BASE_URL || 'http://127.0.0.1:3004';
const output = process.env.KAU_ARTIFACTS || 'artifacts/fx';
const graph = makeBoard(EXPANDED_MAP);
const expectedEffect = '/fx/library/p12/ogg/container_open.ogg';
const configuration = { executablePath: process.env.CHROMIUM_PATH, headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };

function watch(page, allow = () => false) {
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && /shader|webgl|csp|violates|uncaught/i.test(message.text())) problems.push(message.text());
  });
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (!response.ok() && response.status() >= 400 && path.startsWith('/fx/') && !allow(path)) {
      problems.push(response.status() + ' ' + path);
    }
  });
  return problems;
}

const metric = (page, label) => page.locator('#metrics div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');
const value = async (page, label) => Number((await metric(page, label).innerText()).split(' ')[0]);
const seek = (page, time) => page.locator('#timeline').evaluate((input, value) => {
  input.value = value;
  input.dispatchEvent(new Event('input'));
}, time);
const waitMetric = async (page, label, threshold) => page.waitForFunction(({ label, threshold }) =>
  [...document.querySelectorAll('#metrics > div')].some(div => div.children[0].textContent === label &&
    parseFloat(div.children[1].textContent) >= threshold), { label, threshold }, { timeout: 70_000 });

test('the FX Lab uses the HQ renderer and inspects the full sequence, states, audio and presets', { timeout: 300_000 }, async t => {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch(configuration);
  t.after(() => browser.close());
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', acceptDownloads: true });
  const page = await desktop.newPage();
  const errors = watch(page);
  await page.goto(origin + '/fx-lab');
  await page.locator('#view[data-renderer="headquarters"]').waitFor({ timeout: 90_000 });
  assert.equal(await page.locator('#category option').count(), 12);
  assert.equal(await page.locator('#asset').inputValue(), 'p10.sam_burn_container');
  await page.locator('#camera').selectOption('inspect');
  await seek(page, 1.35);
  await waitMetric(page, 'Animations', 1);
  await waitMetric(page, 'Lights', 1);
  await page.screenshot({ path: output + '/fx-lab-sam-ignition-desktop.png', timeout: 90_000 });
  await seek(page, 2.25);
  await waitMetric(page, 'Particles', 1);
  await page.screenshot({ path: output + '/fx-lab-sam-aftermath-desktop.png', timeout: 90_000 });
  await page.getByRole('button', { name: 'Rotate right' }).click();
  await page.locator('#layer').check();
  await page.locator('#lighting').selectOption('corridor');
  await seek(page, 2.35);
  await page.screenshot({ path: output + '/fx-lab-corridor-layers.png', timeout: 90_000 });
  await seek(page, 4);
  await page.waitForFunction(() => [...document.querySelectorAll('#metrics > div')].some(div =>
    div.children[0].textContent === 'Particles' && div.children[1].textContent === '0'));
  await page.locator('#layer').uncheck();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('#metrics dd')].at(-1).textContent === '0');

  await page.locator('#approval').selectOption('testing');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export preset' }).click();
  const saved = JSON.parse(await readFile(await (await download).path(), 'utf8'));
  assert.equal(saved.asset, 'p10.sam_burn_container');
  assert.equal(saved.approval, 'testing');
  await page.locator('#import').setInputFiles({ name: 'sam.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...saved, approval: 'needs refinement', settings: { ...saved.settings, scale: 1.1 } })) });
  await page.getByText('Preset loaded for this browser.').waitFor();
  assert.equal(await page.locator('#approval').inputValue(), 'needs refinement');

  await page.locator('#category').selectOption('Fire');
  await page.locator('#asset').selectOption('p01.burn');
  await page.locator('#loose').check();
  const response = page.waitForResponse(response => response.url().includes('/frames/fire_') && response.ok());
  await page.getByRole('button', { name: 'Next frame' }).click();
  await response;
  await page.locator('#category').selectOption('Universal animations');
  await page.locator('#asset').selectOption('p09.walk');
  await seek(page, .35);
  await waitMetric(page, 'Animations', 1);
  await page.locator('#category').selectOption('Objects');
  await page.locator('#asset').selectOption('p07.crate_intact');
  await page.locator('#object-state').selectOption('opened');
  await seek(page, .8);
  await waitMetric(page, 'Instances', 1);
  await page.screenshot({ path: output + '/fx-lab-object-open.png', timeout: 90_000 });

  await page.getByRole('button', { name: 'Enable audio' }).click();
  await page.getByRole('button', { name: 'Mute audio' }).waitFor();
  await page.locator('#category').selectOption('Environmental audio');
  await page.locator('#asset').selectOption('p11.ventilation');
  await page.route('**/fx/library/p11/loops/ventilation.ogg', route => route.abort());
  const wav = page.waitForResponse(response => response.url().endsWith('/fallback/ventilation.wav') && response.ok());
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await wav;
  await waitMetric(page, 'Audio', 1);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: 'Mute audio' }).click();
  await page.getByRole('button', { name: 'Enable audio' }).waitFor();
  assert.deepEqual(errors, []);

  const measured = [];
  const sample = async (device, screenshot, target) => {
    await target.locator('#category').selectOption('Atmosphere');
    await target.locator('#asset').selectOption('p02.steam');
    await target.locator('#layer').check();
    await target.locator('#lighting').selectOption('room');
    await target.getByRole('button', { name: 'Restart' }).click();
    await waitMetric(target, 'FPS', .1);
    await waitMetric(target, 'Instances', 2);
    const sample = { device, quality: await target.locator('#quality').inputValue() };
    for (const field of ['FPS', 'Frame time', 'Draw calls', 'Triangles', 'Instances', 'FX textures']) sample[field] = await value(target, field);
    measured.push(sample);
    await target.getByRole('button', { name: 'Pause', exact: true }).click();
    await target.screenshot({ path: output + '/' + screenshot, timeout: 90_000 });
  };
  await sample('desktop 1440×900', 'fx-lab-desktop-metrics.png', page);
  await desktop.close();

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
    isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const phone = await mobile.newPage();
  const phoneErrors = watch(phone);
  await phone.goto(origin + '/fx-lab');
  await phone.locator('#view[data-renderer="headquarters"]').waitFor({ timeout: 90_000 });
  assert.equal(await phone.locator('#quality').inputValue(), 'low');
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await seek(phone, 1.35);
  await waitMetric(phone, 'Lights', 1);
  await phone.screenshot({ path: output + '/fx-lab-mobile-portrait.png', timeout: 90_000 });
  await sample('emulated portrait 390×844', 'fx-lab-mobile-metrics.png', phone);
  assert.deepEqual(phoneErrors, []);
  await writeFile(output + '/performance.json', JSON.stringify(measured, null, 2) + '\n');
  await mobile.close();
});

async function api(context, path, data, allowFailure = false) {
  const response = data == null ? await context.request.get(origin + path) :
    await context.request.post(origin + path, { data, headers: { origin } });
  const result = response.status() === 204 ? null : await response.json();
  if (!allowFailure) assert.ok(response.ok(), JSON.stringify(result));
  return result;
}

function nearestSearch(view) {
  const searchTiles = new Set(containerSites.flatMap(({ tile }) => [
    tile, ...graph.neighbors(tile, view.routing, false).filter(other => graph.roomAt(tile) === graph.roomAt(other)),
  ]));
  const queue = [...searchTiles];
  const distance = new Map(queue.map(tile => [tile, 0]));
  for (const tile of queue) {
    for (const previous of graph.neighbors(tile, view.routing, false)) {
      if (distance.has(previous)) continue;
      distance.set(previous, distance.get(tile) + 1);
      queue.push(previous);
    }
  }
  return Object.keys(view.me.routes).sort((a, b) => distance.get(a) - distance.get(b))[0];
}

test('a real Lockdown match plays a searched-container cue only for the searching seat and restores without replay', { timeout: 300_000 }, async t => {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch(configuration);
  t.after(() => browser.close());
  const contexts = await Promise.all(Array.from({ length: 6 }, () => browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  })));
  await Promise.all(contexts.map(context => api(context, '/api/auth/local', {})));
  assert.equal((await api(contexts[0], '/api/auth/session')).presentationPreview, true);
  const create = await api(contexts[0], '/api/lobbies', {});
  const path = '/api/lobbies/' + create.code;
  const read = seat => api(contexts[seat], path);
  const act = async (seat, action, fields = {}) => {
    const view = await read(seat);
    return api(contexts[seat], path + '/action', { action, epoch: view.epoch, seq: view.me.seq, ...fields });
  };
  await Promise.all(contexts.slice(1).map(context => api(context, path + '/join', {})));
  for (let seat = 0; seat < contexts.length; seat++) await act(seat, 'ready', { ready: true });
  const started = await act(0, 'start');
  const seats = started.players.map(player => player.id);
  let holder = started;
  for (let step = 0; step < 90 && !holder.me.actions.includes('searchContainer'); step++) {
    const seat = seats.indexOf(holder.active);
    assert.ok(seat >= 0);
    if (seat === 0) {
      holder = await act(0, 'roll');
      const to = nearestSearch(holder);
      if (to) holder = await act(0, 'move', { to });
      if (holder.me.actions.includes('searchContainer')) break;
    }
    await act(seat, 'end');
    holder = await read(0);
  }
  assert.ok(holder.me.actions.includes('searchContainer'));
  const container = holder.me.containers.find(value => !value.searched);
  const actor = await contexts[0].newPage();
  const errors = watch(actor);
  const requested = [];
  actor.on('request', request => requested.push(new URL(request.url()).pathname));
  await actor.goto(origin + '/?lobby=' + create.code);
  await actor.locator('canvas[data-presentation="preview"]').waitFor({ timeout: 90_000 });
  await actor.evaluate(() => { window.fxTestHud = document.querySelector('.game-clock h2'); });
  await actor.waitForResponse(response => response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/lobbies/' + create.code && response.ok());
  assert.equal(await actor.evaluate(() => window.fxTestHud === document.querySelector('.game-clock h2')), true);
  await actor.getByText('Menu', { exact: true }).tap();
  await actor.getByRole('button', { name: 'Enable FX audio' }).tap();
  await actor.getByRole('button', { name: 'Mute FX audio' }).waitFor();
  await actor.keyboard.press('Escape');
  let current = await read(0);
  for (let i = 0; i < 7 && current.active !== current.me.id; i++) {
    await act(seats.indexOf(current.active), 'end');
    current = await read(0);
  }
  assert.ok(current.me.actions.includes('searchContainer'));
  const quiet = await read(1);
  const received = actor.waitForResponse(response => new URL(response.url()).pathname === expectedEffect && response.ok(), { timeout: 40_000 });
  await act(0, 'room', { option: 'searchContainer', target: container.id });
  await received;
  const after = await read(0);
  assert.equal(after.me.containers.find(value => value.id === container.id)?.searched, true);
  const unseen = await read(1);
  assert.ok(!Object.hasOwn(unseen, 'presentationEvents'));
  assert.ok(!unseen.players.some(p => Object.hasOwn(p, 'hp') || Object.hasOwn(p, 'role') || Object.hasOwn(p, 'inventory')));
  assert.ok(!unseen.me.containers.some(value => value.id === container.id));
  assert.deepEqual(unseen.me.containers, quiet.me.containers);
  assert.equal(unseen.me.hp, quiet.me.hp);
  await actor.screenshot({ path: output + '/lockdown-container-searched-live-preview.png', timeout: 90_000 });
  assert.equal(requested.filter(pathname => pathname === expectedEffect).length, 1);
  await actor.reload();
  await actor.locator('canvas[data-presentation="preview"]').waitFor({ timeout: 90_000 });
  assert.equal((await read(0)).me.containers.find(value => value.id === container.id)?.searched, true);
  assert.equal(requested.filter(pathname => pathname === expectedEffect).length, 1);
  await act(0, 'finishPlaytest');
  await actor.getByRole('heading', { name: 'Lockdown ended' }).waitFor({ timeout: 20_000 });
  assert.deepEqual(errors, []);
});

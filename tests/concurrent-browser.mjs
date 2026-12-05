import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { CONCURRENT_MAP, concurrentBoard, paths, LOCKDOWN_ROOMS } from '../server/lockdown/concurrent/geometry.js';
import { lootSites } from '../server/lockdown/concurrent/items.js';

const base = process.env.KAU_BASE_URL || 'http://127.0.0.1:3011';
const output = process.env.KAU_ARTIFACTS || 'artifacts/concurrent';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

test('six independent sessions join v3, move simultaneously, render HQ and reconnect safely', { timeout: 165_000 }, async t => {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  const contexts = await Promise.all(Array.from({length: 6}, (_, i) => browser.newContext({
    baseURL: base, extraHTTPHeaders: { Origin: base }, viewport: i ? { width: 393, height: 852 } : { width: 1440, height: 900 },
    isMobile: i === 1, hasTouch: i === 1,
  })));
  const request = async (i, path, data) => {
    const response = data === undefined ? await contexts[i].request.get(path) : await contexts[i].request.post(path, { data });
    const body = response.status() === 204 ? null : await response.json();
    assert.ok(response.ok(), `${path} ${response.status()} ${JSON.stringify(body)}`);
    return body;
  };
  await Promise.all(contexts.map((_, i) => request(i, '/api/auth/local', {})));
  assert.equal((await request(0, '/api/auth/session')).rulesVersion, 3);
  const lobby = await request(0, '/api/lobbies', {});
  const endpoint = '/api/lobbies/' + lobby.code;
  const get = i => request(i, endpoint);
  const send = (i, view, action, other = {}) => request(i, endpoint + '/action',
    { epoch: view.epoch, seq: view.me.seq, action, ...other });
  let views = [lobby, ...await Promise.all(contexts.slice(1).map((_, i) => request(i+1, endpoint + '/join', {})))];
  views = await Promise.all(views.map((view,i) => send(i, view, 'ready', { ready: true })));
  await send(0, views[0], 'start');
  views = await Promise.all(contexts.map((_, i) => get(i)));
  assert.equal(views.filter(view => view.me.role === 'Killer').length, 1);
  assert.equal(new Set(views.map(view => view.me.position)).size, 6);
  assert.equal(new Set(views.map(view => view.clock.refreshAt)).size, 1);
  views.forEach(view => {
    assert.equal(view.phase, 'playing');
    assert.equal(view.me.resources.mp, 20);
    assert.equal(view.me.resources.ap, 1);
    assert.equal(view.gates.length, 0);
    assert.equal(Object.hasOwn(view, 'items'), false);
    assert.equal(Object.hasOwn(view, 'submissions'), false);
    assert.ok(view.players.every(seat => !Object.hasOwn(seat, 'role')));
    assert.ok(view.players.every(seat => seat.id === view.me.id || !Object.hasOwn(seat, 'position')));
  });
  const targets = views.map(view => Object.entries(view.me.destinations).find(([,cost]) => cost === 2)[0]);
  await Promise.all(views.map((view,i) => send(i, view, 'move', { target: targets[i] })));
  let updated;
  for (let i = 0; i < 25; i++) {
    await sleep(100);
    updated = await Promise.all(contexts.map((_, j) => get(j)));
    if (updated.every((view,j) => view.me.position === targets[j])) break;
  }
  updated.forEach((view,i) => {
    assert.equal(view.me.position, targets[i]);
    assert.equal(view.me.resources.mp, 18);
    assert.equal(view.clock.refreshAt, views[i].clock.refreshAt);
  });
  const stale = await contexts[0].request.post(endpoint + '/action', { data: {
    epoch: views[0].epoch, seq: views[0].me.seq, action: 'move', target: targets[0] } });
  assert.equal(stale.status(), 409);

  const launchPage = async i => {
    const page = await contexts[i].newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/?lobby=' + lobby.code);
    await page.locator('.gameplay-shell').waitFor({ timeout: 20_000 });
    await page.locator('canvas[data-board-art="full"]').waitFor({ timeout: 55_000 });
    assert.equal(await page.getByRole('button', { name: 'Roll movement die' }).count(), 0);
    assert.equal(await page.locator('[aria-label="18 of 20 movement points"]').count(), 1);
    assert.equal(await page.locator('[aria-label="1 action points"]').count(), 1);
    await page.screenshot({ path: output + (i ? '/mobile-hq.png' : '/desktop-hq.png') });
    await page.getByRole('button', { name: 'Rotate right' }).click();
    await page.waitForTimeout(450);
    await page.screenshot({ path: output + (i ? '/mobile-rotated.png' : '/desktop-rotated.png') });
    for (let rotation = 0; rotation < 3; rotation++) {
      await page.getByRole('button', { name: 'Rotate right' }).click();
      await page.waitForTimeout(340);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2), true);
    assert.deepEqual(errors, []);
    return page;
  };
  const desktop = await launchPage(0);
  await desktop.reload();
  await desktop.locator('.gameplay-shell').waitFor();
  const rejoined = await get(0);
  assert.equal(rejoined.me.position, targets[0]);
  assert.equal(rejoined.me.resources.mp, 18);
  assert.equal(rejoined.clock.refreshAt, views[0].clock.refreshAt);
  await desktop.close();
  const mobile = await launchPage(1);
  const tapView = await get(1);
  const tapTarget = Object.entries(tapView.me.destinations).find(([,cost]) => cost === 1)[0];
  await mobile.waitForTimeout(900);
  const bounds = await mobile.locator(`.tile.target[data-tile="${tapTarget}"]`).boundingBox();
  const touch = [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2];
  const hit = await mobile.evaluate(([x,y]) => document.elementFromPoint(x,y)?.closest('.tile.target')?.dataset.tile, touch);
  assert.equal(hit, tapTarget, 'Projected touch position should land on the intended tile.');
  const posted = mobile.waitForRequest(request => request.method() === 'POST' &&
    request.url().endsWith(endpoint + '/action') && request.postDataJSON()?.action === 'move');
  await mobile.touchscreen.tap(...touch);
  assert.equal((await posted).postDataJSON().target, tapTarget);
  let selected;
  for (let i = 0; i < 25; i++) {
    await sleep(120);
    selected = await get(1);
    if (selected.me.position === tapTarget) break;
  }
  assert.equal(selected.me.position, tapTarget);
  await mobile.setViewportSize({ width: 852, height: 393 });
  await mobile.waitForTimeout(450);
  await mobile.screenshot({ path: output + '/mobile-landscape.png' });
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 2), true);
  await mobile.close();

  const distances = view => paths(view.me.position, view.me.resources.mp, tile =>
    concurrentBoard.neighbors({ gates: {} }, 'L0', tile, room => !LOCKDOWN_ROOMS.includes(room)));
  const sites = lootSites.filter(site => site.floor === 'L0' && !LOCKDOWN_ROOMS.includes(site.room));
  const player = await get(0);
  const options = distances(player);
  const target = sites.filter(site => options.has(site.tile)).sort((a,b) => options.get(a.tile).length - options.get(b.tile).length)[0];
  assert.ok(target);
  await send(0, player, 'move', { target: target.tile });
  let atSite = player;
  for (let i = 0; i < 45 && atSite.me.position !== target.tile; i++) {
    await sleep(120);
    atSite = await get(0);
  }
  assert.equal(atSite.me.position, target.tile);
  const searched = await send(0, atSite, 'search', { target: target.id });
  assert.equal(searched.me.resources.ap, 0);
  const after = await get(0);
  assert.equal(after.me.resources.mp, atSite.me.resources.mp);
  assert.equal(after.clock.refreshAt, player.clock.refreshAt);
  await writeFile(output + '/network-checks.json', JSON.stringify({
    sessions: contexts.length, board: CONCURRENT_MAP.id, initialKillerCount: 1, uniqueSpawns: 6,
    simultaneousRoutes: targets.length, twoMPConsumedPerPlayer: true, reconnectPreservedResources: true,
    lootSearchPreservedMP: true, desktop: [1440,900], mobile: [[393,852],[852,393]], mobileGridPicking: true, rotations: 4, clientErrors: [],
  }, null, 2));
});

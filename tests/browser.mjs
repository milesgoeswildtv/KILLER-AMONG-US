import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { cell, makeBoard } from '../server/board.js';
import { EXPANDED_MAP } from '../server/maps.js';
import { ROOMS } from '../server/config.js';

const origin = process.env.KAU_BASE_URL || 'http://127.0.0.1:8787';
const screenshots = process.env.KAU_ARTIFACTS || 'artifacts';
const executablePath = process.env.CHROMIUM_PATH;
const coverage = [
  ['control', 'high', 'workshop'], ['after', 'vault'], ['kitchen', 'back'], ['office'],
  ['vault', 'after', 'back'], ['back', 'office', 'kitchen'],
];
const phase = (page, title) => page.getByRole('heading', { name: title, exact: true }).waitFor();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function api(context, path, data) {
  const args = data === undefined ? {} : { data, headers: { origin } };
  const response = await context.request[data === undefined ? 'get' : 'post'](origin + path, args);
  if (response.status() === 204) return null;
  const body = await response.json();
  assert.ok(response.ok(), JSON.stringify({ path, status: response.status(), body }));
  return body;
}

function infer(view, clues) {
  const subjects = { who: 'The person responsible', weapon: 'The weapon used', room: 'The crime scene' };
  return Object.fromEntries(Object.entries(view.pools).map(([type, pool]) => {
    const patterns = clues.flatMap(({ text }) => {
      const match = text.match(new RegExp('^' + subjects[type] + ' (matches none of the following|is restricted to this list): (.+)\\.$'));
      return match ? [[match[1].startsWith('is'), match[2].split(', ')]] : [];
    });
    const values = pool.filter(value => patterns.every(([include, list]) => include === list.includes(value)));
    return [type, values.length === 1 ? values[0] : null];
  }));
}

function strategicDistance(graph, from, reached, view) {
  const visited = new Set([from]);
  const queue = [[from, 0]];
  for (const [cell, d] of queue) {
    if (reached(cell)) return d;
    for (const next of Object.keys(graph.routes(cell, 1, view.routing, view.passageOpen))) {
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push([next, d + 1]);
    }
  }
  return Infinity;
}

function destination(graph, view, target) {
  const reached = typeof target === 'function' ? target : cell => graph.roomAt(cell) === target;
  const current = strategicDistance(graph, view.me.position, reached, view);
  let best = null;
  let score = current;
  for (const candidate of Object.keys(view.me.routes)) {
    const next = strategicDistance(graph, candidate, reached, view);
    if (next < score) { best = candidate; score = next; }
  }
  return best;
}

test('six Chromium identities play a full match and recover the same seat after sign-out', { timeout: 1_500_000 }, async t => {
  await mkdir(screenshots, { recursive: true });
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const contexts = await Promise.all(Array.from({ length: 6 }, (_, index) => browser.newContext(index === 1
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1440, height: 1000 } })));
  const host = await contexts[0].newPage();
  const mobile = await contexts[1].newPage();
  const errors = [];
  for (const page of [host, mobile]) page.on('pageerror', error => errors.push(error.message));
  await host.goto(origin);
  await host.getByRole('button', { name: 'Enter local playtest' }).waitFor();
  await host.screenshot({ path: screenshots + '/desktop-entry.png' });
  await host.getByRole('button', { name: 'Enter local playtest' }).click();
  await host.getByRole('button', { name: 'Create lobby' }).click();
  await phase(host, 'Case lobby');
  const code = new URL(host.url()).searchParams.get('lobby');
  const base = '/api/lobbies/' + code;
  const read = index => api(contexts[index], base);
  const act = async (index, action, params = {}) => {
    const state = await read(index);
    return api(contexts[index], base + '/action', { action, ...params, epoch: state.epoch, seq: state.me.seq });
  };

  await mobile.goto(origin);
  await mobile.getByRole('button', { name: 'Enter local playtest' }).click();
  await mobile.getByLabel('Lobby code').fill(code.toLowerCase());
  await mobile.getByRole('button', { name: 'Join lobby' }).click();
  await phase(mobile, 'Case lobby');
  await mobile.screenshot({ path: screenshots + '/mobile-lobby.png' });

  for (let index = 2; index < contexts.length; index++) {
    await api(contexts[index], '/api/auth/local', {});
    await api(contexts[index], base + '/join', {});
    await act(index, 'ready', { ready: true });
  }
  const firstSeat = (await read(1)).me.id;
  await mobile.getByRole('button', { name: 'Sign out' }).click();
  const rejected = await contexts[1].request.get(origin + base);
  assert.equal(rejected.status(), 401);
  await mobile.getByRole('button', { name: 'Enter local playtest' }).click();
  await phase(mobile, 'Case lobby');
  assert.equal((await read(1)).me.id, firstSeat);
  await host.getByRole('button', { name: 'Ready up' }).click();
  await mobile.getByRole('button', { name: 'Ready up' }).click();
  await host.getByRole('button', { name: 'Start match' }).click();
  await phase(host, 'The investigation');
  await phase(mobile, 'The investigation');
  const initial = await Promise.all(contexts.map((_, i) => read(i)));
  assert.equal(initial.filter(v => v.me.role === 'Killer').length, 1);
  for (const state of initial) {
    assert.equal(state.players.some(p => 'role' in p || 'hand' in p || 'subject' in p), false);
    assert.equal(state.result, null);
  }
  const indexOf = id => initial.findIndex(p => p.me.id === id);
  await host.getByRole('button', { name: 'Roll movement die' }).click();
  await host.getByLabel('Destination').waitFor();
  await host.screenshot({ path: screenshots + '/desktop-movement.png' });
  await mobile.getByText('Case files', { exact: true }).click();
  await mobile.getByRole('button', { name: 'My hand', exact: true }).click();
  await mobile.keyboard.press('Escape');
  await mobile.screenshot({ path: screenshots + '/mobile-casebook.png', fullPage: true });
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth === window.innerWidth));

  assert.equal(initial[0].map.width, EXPANDED_MAP.width);
  const graph = makeBoard(EXPANDED_MAP);
  const found = contexts.map(() => new Set());
  let claimedCase;
  let filedBy;
  const started = Date.now();
  let witnessed = false;
  let touchMoved = false;
  let checkedForeignSeat = false;
  while (Date.now() - started < 1_400_000) {
    const snapshot = await read(0);
    if (snapshot.phase === 'finished') break;
    if (snapshot.phase === 'turn') {
      const index = indexOf(snapshot.active);
      let current = index === 0 ? snapshot : await read(index);
      const assigned = coverage[index].find(room => !found[index].has(room));
      const target = assigned ?? (index === 0 ? 'casino' : null);
      if (target && graph.roomAt(current.me.position) !== target) {
        if (!current.me.die) current = await act(index, 'roll');
        const next = destination(graph, current, target);
        if (next) {
          if ((index === 0 && current.round === 1) || (index === 1 && !touchMoved)) {
            const page = index === 0 ? host : mobile;
            const tile = page.locator(`[data-tile="${next}"].target`);
            await tile.waitFor();
            await tile[index === 0 ? 'click' : 'tap']();
            const limit = Date.now() + 5000;
            do { await wait(100); current = await read(index); }
            while (current.me.position !== next && Date.now() < limit);
            assert.equal(current.me.position, next);
            if (index === 1) touchMoved = true;
          } else current = await act(index, 'move', { to: next });
        }
      }
      if (assigned && graph.roomAt(current.me.position) === assigned) {
        if (!current.me.die) current = await act(index, 'roll');
        if (current.me.actions.includes('search')) {
          const next = await act(index, 'room', { option: 'search' });
          if (next.me.evidence.length > current.me.evidence.length) found[index].add(assigned);
        }
      }
      await act(index, 'end');
      if (!checkedForeignSeat) {
        const outsider = await browser.newContext();
        await api(outsider, '/api/auth/local', {});
        assert.equal((await outsider.request.get(origin + base)).status(), 403);
        assert.equal((await outsider.request.post(origin + base + '/join', { data: {}, headers: { origin } })).status(), 409);
        await outsider.close();
        checkedForeignSeat = true;
      }
      continue;
    }
    if (snapshot.phase === 'discussion') {
      const privateViews = await Promise.all(contexts.map((_, i) => read(i)));
      const clueTexts = [...new Set(privateViews.flatMap(v => v.me.evidence.map(c => c.text)))];
      console.log(`Round ${snapshot.round} conference · ${clueTexts.length} variant texts shared · lead has ${snapshot.me.evidence.length} clues`);
      // Each simulated player may voluntarily share verified clues in discussion.
      for (let index = 0; index < contexts.length; index++) {
        for (const clue of privateViews[index].me.evidence) await act(index, 'chat', { text: clue.text });
      }
      const discussed = await read(0);
      claimedCase = infer(discussed, discussed.conference.chat);
      if (Object.values(claimedCase).every(Boolean) && discussed.me.canAccuse && witnessed) {
        await host.getByRole('heading', { name: /Secure filing|Cover your tracks/ }).waitFor();
        if (discussed.me.role !== 'Killer') await host.getByLabel('Suspect', { exact: true }).selectOption(claimedCase.who);
        await host.getByLabel('Weapon', { exact: true }).selectOption(claimedCase.weapon);
        await host.getByLabel('Room', { exact: true }).selectOption(claimedCase.room);
        await host.screenshot({ path: screenshots + '/desktop-sealed-filing.png' });
        await host.getByRole('button', { name: /File accusation|Cover your tracks/, exact: true }).click();
        await host.getByText('Your sealed filing was recorded.').waitFor();
        filedBy = discussed.me.id;
        assert.equal((await read(1)).me.filed, false);
        assert.equal('queue' in await read(1), false);
      }
      await wait(Math.max(snapshot.deadline - Date.now() + 150, 200));
      continue;
    }
    if (snapshot.phase === 'voting') {
      const target = initial[1].me.id;
      await mobile.getByLabel('Witness').selectOption(target);
      await mobile.getByRole('button', { name: 'Cast vote' }).click();
      await mobile.getByText('Your vote is recorded.').waitFor();
      await wait(Math.max(snapshot.deadline - Date.now() + 150, 200));
      continue;
    }
    if (snapshot.phase === 'testimony') {
      await phase(mobile, 'Testimony');
      const witness = indexOf(snapshot.conference.witness);
      const evidence = (await read(witness)).me.testimonyChoices;
      if (evidence.length && witness === 1) {
        await mobile.getByRole('button', { name: evidence[0].text, exact: true }).click();
        await phase(mobile, 'The investigation');
        const limit = Date.now() + 5000;
        while ((await read(0)).phase === 'testimony' && Date.now() < limit) await wait(100);
        assert.ok((await read(0)).publicCase.testimony.some(c => c.text === evidence[0].text));
        witnessed = true;
      } else await act(witness, 'testify', { text: evidence[0]?.text });
    }
  }
  const result = await read(0);
  assert.equal(result.phase, 'finished');
  assert.equal(result.result.player, filedBy);
  assert.deepEqual(result.result.solution, claimedCase);
  assert.ok(witnessed && touchMoved);
  await phase(host, 'You won');
  await host.screenshot({ path: screenshots + '/desktop-case-closed.png' });
  await mobile.getByText('CASE CLOSED').waitFor();
  await mobile.screenshot({ path: screenshots + '/mobile-case-closed.png', fullPage: true });
  await host.getByRole('button', { name: 'Reopen lobby' }).click();
  await phase(host, 'Case lobby');
  assert.equal((await read(1)).phase, 'lobby');
  assert.deepEqual(errors, []);
});

test('mobile Suspects gallery and a solo match with five bots', { timeout: 45_000 }, async t => {
  await mkdir(screenshots, { recursive: true });
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByRole('button', { name: 'Enter local playtest' }).click();
  await page.getByRole('button', { name: 'Create lobby' }).click();
  await phase(page, 'Case lobby');

  const trigger = page.getByRole('button', { name: 'Suspects', exact: true });
  await trigger.tap();
  const gallery = page.getByRole('dialog');
  await gallery.getByRole('heading', { name: 'Suspects', exact: true }).waitFor();
  assert.equal(await gallery.locator('.suspect-gold').count(), 12);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
  await page.screenshot({ path: screenshots + '/mobile-suspects.png' });
  await gallery.getByRole('button', { name: 'Sam · The Firestarter', exact: true }).tap();
  await gallery.getByRole('img', { name: 'Sam dossier infographic' }).waitFor();
  await gallery.getByRole('button', { name: 'Killer card', exact: true }).tap();
  await gallery.getByRole('img', { name: 'Sam Killer variation' }).waitFor();
  await gallery.getByRole('button', { name: 'Game piece', exact: true }).tap();
  await gallery.getByRole('img', { name: 'The Firestarter game piece' }).waitFor();
  await page.waitForFunction(() => document.querySelector('.dossier-piece img')?.naturalWidth > 0);
  await page.screenshot({ path: screenshots + '/mobile-suspect-detail.png' });
  await gallery.getByRole('button', { name: 'Next suspect', exact: true }).tap();
  await gallery.getByRole('heading', { name: 'Kass', exact: true }).waitFor();
  await gallery.getByRole('button', { name: /all suspects/i }).tap();
  await gallery.getByRole('button', { name: 'Highsmokezz · The Remnant', exact: true }).tap();
  await gallery.getByRole('heading', { name: 'Highsmokezz', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await gallery.waitFor({ state: 'hidden' });
  assert.equal(await trigger.evaluate(node => node === document.activeElement), true);

  const code = new URL(page.url()).searchParams.get('lobby');
  const read = () => api(context, '/api/lobbies/' + code);
  await page.getByRole('button', { name: 'Fill with bots' }).tap();
  await page.getByRole('button', { name: 'Remove bots' }).waitFor();
  assert.equal((await read()).players.filter(p => p.bot).length, 5);
  await page.getByRole('button', { name: 'Remove bots' }).tap();
  await page.getByRole('button', { name: 'Fill with bots' }).waitFor();
  assert.equal((await read()).players.length, 1);
  await page.getByRole('button', { name: 'Fill with bots' }).tap();
  await page.getByRole('button', { name: 'Ready up' }).tap();
  await page.getByRole('button', { name: 'Start match' }).tap();
  await phase(page, 'Your turn');
  await page.getByRole('button', { name: 'End turn', exact: true }).tap();
  // Freeze client polling while the Durable Object alarms play all five bot turns.
  await page.context().setOffline(true);
  await wait(6000);
  await page.context().setOffline(false);
  await page.getByText(/^Round 2\b/).waitFor();
  await phase(page, 'Your turn');
  const current = await read();
  assert.equal(current.active, current.me.id);
  assert.equal(current.players.filter(p => p.bot).length, 5);
  assert.equal(current.players.some(p => 'role' in p || 'subject' in p || 'hand' in p), false);
  await trigger.tap();
  await gallery.getByRole('heading', { name: 'Suspects' }).waitFor();
});

test('piece redemption equips the recipient’s original artwork on the 3D board', { timeout: 180_000 }, async t => {
  await mkdir(screenshots, { recursive: true });
  const browser = await chromium.launch({ executablePath, headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  const [issuer, recipient, outsider] = await Promise.all([
    browser.newContext({ viewport: { width: 1440, height: 1000 } }),
    browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }),
    browser.newContext(),
  ]);
  const admin = await issuer.newPage();
  const player = await recipient.newPage();
  const errors = [];
  admin.on('pageerror', error => errors.push(error.message));
  player.on('pageerror', error => errors.push(error.message));
  player.on('console', message => {
    if (message.type() === 'error' && /shader|webgl/i.test(message.text())) errors.push(message.text());
  });
  await player.addInitScript(() => {
    window.boardPieceTextures = new Set();
    for (const method of ['texImage2D', 'texSubImage2D']) {
      const upload = WebGL2RenderingContext.prototype[method];
      WebGL2RenderingContext.prototype[method] = function (...args) {
        const image = args.at(-1);
        if (image instanceof HTMLImageElement && image.src.endsWith('/token.webp')) {
          window.boardPieceTextures.add(new URL(image.src).pathname);
        }
        return upload.apply(this, args);
      };
    }
  });
  for (const context of [issuer, recipient, outsider]) await api(context, '/api/auth/local', {});
  await admin.goto(origin);
  await player.goto(origin);
  await player.getByRole('button', { name: 'Settings', exact: true }).tap();
  const playerSettings = player.getByRole('dialog', { name: 'Settings', exact: true });
  await playerSettings.getByRole('heading', { name: 'Player ID', exact: true }).waitFor();
  const id = await playerSettings.locator('.player-id code').textContent();
  assert.match(id, /^KAU-[A-F0-9]{32}$/);
  await admin.getByRole('button', { name: 'Settings', exact: true }).click();
  const adminSettings = admin.getByRole('dialog', { name: 'Settings', exact: true });
  await adminSettings.getByLabel('Recipient Player ID').fill(id);
  await adminSettings.getByRole('combobox', { name: 'Game piece', exact: true }).selectOption('sam');
  await adminSettings.getByRole('button', { name: 'Generate code', exact: true }).click();
  const generated = adminSettings.locator('.issued-code code');
  await generated.waitFor();
  const code = await generated.textContent();
  const wrong = await outsider.request.post(origin + '/api/settings/redeem', { headers: { origin }, data: { code } });
  assert.equal(wrong.status(), 400);
  await playerSettings.getByLabel('Redeem code', { exact: true }).fill(code.toLowerCase());
  await playerSettings.getByRole('button', { name: 'Redeem game piece', exact: true }).tap();
  await playerSettings.getByText('Game piece unlocked and equipped for new matches.').waitFor();
  await playerSettings.getByRole('img', { name: 'The Firestarter game piece' }).waitFor();
  const replay = await recipient.request.post(origin + '/api/settings/redeem', { headers: { origin }, data: { code } });
  assert.equal(replay.status(), 400);
  await playerSettings.getByRole('button', { name: 'Use standard marker' }).tap();
  await playerSettings.getByRole('button', { name: 'Equip game piece' }).tap();
  await playerSettings.getByText('Game piece equipped for new matches.').waitFor();
  await playerSettings.getByRole('button', { name: 'Close', exact: true }).tap();
  await player.reload();
  await player.getByRole('button', { name: 'Settings', exact: true }).tap();
  await playerSettings.getByRole('heading', { name: 'The Firestarter', exact: true }).waitFor();
  await player.screenshot({ path: screenshots + '/mobile-piece-settings.png' });
  await playerSettings.getByRole('button', { name: 'Close', exact: true }).tap();
  await player.getByRole('button', { name: 'Create lobby' }).tap();
  await phase(player, 'Case lobby');
  await player.getByRole('button', { name: 'Fill with bots' }).tap();
  await player.getByRole('button', { name: 'Ready up' }).tap();
  await player.getByRole('button', { name: 'Start match' }).tap();
  await phase(player, 'Your turn');
  const matchCode = new URL(player.url()).searchParams.get('lobby');
  const match = await api(recipient, '/api/lobbies/' + matchCode);
  assert.equal(match.players.find(p => p.id === match.me.id).character, 'Sam');
  assert.equal(match.players.filter(p => p.piece).length, 1);
  await player.locator('.tabletop-surface[data-board-art="full"]').waitFor({ timeout: 90_000 });
  await player.waitForFunction(() => window.boardPieceTextures.has('/characters/sam/token.webp'));
  assert.deepEqual(await player.evaluate(() => [...window.boardPieceTextures]), ['/characters/sam/token.webp']);
  assert.equal(await player.locator('.piece.mine.world-unit .piece-token').isVisible(), false);
  await player.screenshot({ path: screenshots + '/equipped-firestarter-mobile.png' });
  await player.getByRole('button', { name: 'Rotate right' }).tap();
  await player.getByRole('button', { name: 'Roll movement die' }).tap();
  const destination = player.locator('[data-tile="19,13"]');
  await destination.tap();
  await destination.waitFor({ state: 'detached' });
  await player.locator('.stage.walking').waitFor({ state: 'hidden' });
  assert.equal((await api(recipient, '/api/lobbies/' + matchCode)).me.position, '19,13');
  assert.equal(await player.locator('.piece.mine .piece-token').getAttribute('src'), '/characters/sam/token.webp');
  await player.screenshot({ path: screenshots + '/equipped-firestarter-after-move.png' });
  assert.deepEqual(errors, []);
});

test('restricted tabletop maintains identical scale and lets players tap a rotated doorway', { timeout: 120_000 }, async t => {
  await mkdir(screenshots, { recursive: true });
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const matrix = page => page.locator('.hit-plane').evaluate(node => {
    const m = new DOMMatrix(getComputedStyle(node).transform);
    return [m.a, m.b, m.c, m.d, m.e, m.f];
  });

  for (const mobile of [false, true]) {
    const device = mobile ? 'mobile' : 'desktop';
    const context = await browser.newContext(mobile
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
      : { viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    // Actual WebGL assets are covered by the HQ suite. Exercise this action
    // loop through the fallback too, without competing for a software GPU.
    await page.route('**/generated/*scene.js', route => route.abort());
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const use = async name => page.getByRole('button', { name, exact: true })[mobile ? 'tap' : 'click']();
    await page.goto(origin);
    for (const name of ['Enter local playtest', 'Create lobby', 'Fill with bots']) await use(name);
    await page.getByRole('button', { name: 'Remove bots', exact: true }).waitFor();
    await use('Ready up');
    await use('Start match');
    const code = new URL(page.url()).searchParams.get('lobby');
    const base = '/api/lobbies/' + code;
    const stage = page.locator('.stage');
    const piece = page.locator('.piece.mine');
    await piece.waitFor({ state: 'attached' });
    await page.waitForFunction(() => document.querySelector('.tabletop-surface')?.width > 350);
    await stage.scrollIntoViewIfNeeded();
    await stage.screenshot({ path: screenshots + '/tabletop-' + device + '.png', animations: 'disabled' });
    await use('Roll movement die');
    const [dx, dy, sx, sy] = EXPANDED_MAP.doors.casino.both[0];
    const doorway = cell(dx, dy);
    const target = page.locator(`[data-tile="${doorway}"].target`);
    await target.waitFor();
    const state = await api(context, base);
    assert.deepEqual(state.me.routes[doorway], [doorway]);
    for (const name of ['Zoom in', 'Zoom out', 'Fit', 'Center on your piece']) {
      assert.equal(await page.getByRole('button', { name, exact: true }).count(), 0);
    }
    assert.equal(await page.getByRole('button', { name: 'Recenter on player', exact: true }).count(), 1);
    await stage.scrollIntoViewIfNeeded();

    const before = await matrix(page);
    const { x, y, width, height } = await stage.boundingBox();
    const start = { x: x + width / 2, y: y + height / 2 };
    if (mobile) {
      const cdp = await context.newCDPSession(page);
      const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
      // A horizontal swipe must neither move the camera nor select a tile.
      await touch('touchStart', [start]);
      await touch('touchMove', [{ x: start.x + 40, y: start.y }]);
      await touch('touchEnd', []);
      // Vertical page scrolling remains available when a gesture starts on the board.
      await page.evaluate(() => { window.scrollTo(0, 0); });
      const offset = await stage.boundingBox();
      const x = offset.x + width / 2;
      const y = Math.min(offset.y + 110, 720);
      await touch('touchStart', [{ x, y }]);
      await touch('touchMove', [{ x, y: y - 45 }]);
      await touch('touchMove', [{ x, y: y - 83 }]);
      await touch('touchEnd', []);
      assert.equal(await page.evaluate(() => window.scrollY), 0);
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + 40, start.y + 18, { steps: 4 });
      await page.mouse.up();
      await page.mouse.wheel(0, -128);
    }
    assert.deepEqual(await matrix(page), before);
    assert.equal((await api(context, base)).me.position, cell(sx, sy));

    const [a, , c] = before;
    const axes = [[a,c],[c,-a],[-a,-c],[-c,a]];
    const waitOrientation = ([rx, rz]) => page.waitForFunction(([rx, rz]) => {
      const m = new DOMMatrix(getComputedStyle(document.querySelector('.hit-plane')).transform);
      const len = Math.hypot(m.a, m.c);
      const expected = Math.hypot(rx, rz);
      return Math.abs(m.a / len - rx / expected) < .00001 &&
        Math.abs(m.c / len - rz / expected) < .00001;
    }, [rx, rz]);
    for (const [quarter, name] of [[1,'Rotate right'],[2,'Rotate right'],[3,'Rotate right'],[0,'Rotate right'],[3,'Rotate left']]) {
      await use(name);
      await waitOrientation(axes[quarter]);
      const presentation = await stage.evaluate(node => {
        const m = new DOMMatrix(getComputedStyle(node.querySelector('.hit-plane')).transform);
        const rect = node.getBoundingClientRect();
        const labels = Array.from(node.querySelectorAll('.room-name[style*="visibility: visible"] > span'),
          label => label.getBoundingClientRect());
        return {
          cellsAcross: node.clientWidth / (32 * Math.hypot(m.a, m.c)),
          labelsInside: labels.every(r => r.left >= rect.left && r.right <= rect.right &&
            r.top >= rect.top && r.bottom <= rect.bottom),
          labelOverlap: labels.some((r, i) => labels.slice(i + 1).some(s =>
            r.left < s.right && r.right > s.left && r.top < s.bottom && r.bottom > s.top)),
        };
      });
      assert.ok(Math.abs(presentation.cellsAcross - 12) < .1, JSON.stringify(presentation));
      assert.ok(presentation.labelsInside && !presentation.labelOverlap, JSON.stringify(presentation));
      await target[mobile ? 'tap' : 'click']({ trial: true });
    }
    await stage.screenshot({ path: screenshots + '/tabletop-' + device + '-rotated.png', animations: 'disabled' });

    await page.evaluate(() => {
      const node = document.querySelector('.hit-plane');
      window.walkPoses = [];
      new MutationObserver(() => window.walkPoses.push(node.style.transform))
        .observe(node, { attributes: true, attributeFilter: ['style'] });
    });
    const move = page.waitForResponse(response => response.request().method() === 'POST'
      && response.url().endsWith('/action') && response.request().postDataJSON()?.action === 'move');
    await target[mobile ? 'tap' : 'click']();
    const result = await move;
    assert.equal(result.request().postDataJSON().to, doorway);
    assert.equal(result.ok(), true);
    assert.deepEqual((await result.json()).me.travel.path, [doorway]);
    await target.waitFor({ state: 'detached' });
    await page.locator('.stage.walking').waitFor({ state: 'hidden' });
    assert.equal((await api(context, base)).me.position, doorway);
    assert.ok(await page.evaluate(() => new Set(window.walkPoses).size >= 3), 'camera follows through intermediate positions');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('independent lanterns and server concealment persist through movement, refresh and a conference', { timeout: 240_000 }, async t => {
  await mkdir(screenshots, { recursive: true });
  const browser = await chromium.launch({
    executablePath, headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  t.after(() => browser.close());
  const contexts = await Promise.all(Array.from({ length: 6 }, (_, i) => browser.newContext(i === 0
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { reducedMotion: 'reduce' })));
  await Promise.all(contexts.map(context => api(context, '/api/auth/local', {})));
  const created = await api(contexts[0], '/api/lobbies', {});
  const path = '/api/lobbies/' + created.code;
  const read = seat => api(contexts[seat], path);
  const act = async (seat, action, params = {}) => {
    const state = await read(seat);
    return api(contexts[seat], path + '/action', { ...params, action, epoch: state.epoch, seq: state.me.seq });
  };
  for (let seat = 0; seat < contexts.length; seat++) {
    if (seat) await api(contexts[seat], path + '/join', {});
    await act(seat, 'ready', { ready: true });
  }
  const started = await act(0, 'start');
  assert.deepEqual([started.map.width, started.map.height], [35, 33]);
  const runnerSeat = 4;
  const [viewer, second] = await Promise.all([contexts[0].newPage(), contexts[runnerSeat].newPage()]);
  const errors = [];
  const open = origin + '/?lobby=' + created.code;
  await Promise.all([viewer, second].map(async page => {
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(open);
    await page.locator('.tabletop-surface[data-board-art="full"]').waitFor();
    await page.waitForFunction(() => document.querySelector('.hit-plane').style.transform.startsWith('matrix'));
    await page.waitForLoadState('networkidle');
  }));
  const runner = started.players[runnerSeat].id;
  const token = viewer.locator(`.piece[data-player="${runner}"]`);
  const self = viewer.locator('.piece.mine');
  const graph = makeBoard(EXPANDED_MAP);
  const peer = await read(runnerSeat);
  assert.ok(graph.neighbors(started.me.position, started.routing, false).includes(peer.me.position));
  assert.equal(Object.hasOwn(started.players[runnerSeat], 'position'), false);
  assert.equal(Object.hasOwn(peer.players[0], 'position'), false);
  assert.equal(await token.count(), 0);
  for (const page of [viewer, second]) assert.equal(await page.locator('.piece').count(), 1);

  const sample = (page, points) => page.evaluate(points => {
    const canvas = document.querySelector('.tabletop-surface');
    const matrix = new DOMMatrix(getComputedStyle(document.querySelector('.hit-plane')).transform);
    const ctx = canvas.getContext('2d');
    return points.map(([x, y]) => {
      const point = matrix.transformPoint(new DOMPoint((x - 0.5) * 32, (y - 0.5) * 32));
      const pixels = ctx.getImageData(Math.round(point.x * canvas.width / canvas.clientWidth),
        Math.round(point.y * canvas.height / canvas.clientHeight), 1, 1).data;
      return Math.round(0.21 * pixels[0] + 0.72 * pixels[1] + 0.07 * pixels[2]);
    });
  }, points);
  const points = [[19, 14], [18, 14], [14, 12], [19, 17], [19, 12]];
  const [hostLight, peerLight] = await Promise.all([sample(viewer, points), sample(second, points)]);
  // Compare the same floor points between sessions. Nearby furniture and the
  // original floor texture can be brighter than the tile under a token.
  assert.ok(hostLight[0] - hostLight[1] > peerLight[0] - peerLight[1] + 8, JSON.stringify({ hostLight, peerLight }));
  assert.ok(hostLight[2] < 23 && hostLight[3] > hostLight[2] + 4, JSON.stringify(hostLight));
  assert.ok(hostLight[0] > hostLight[2] + 38, JSON.stringify(hostLight));
  const shape = await viewer.evaluate(async () => {
    const { BoardLighting } = await import('/board-lighting.js');
    const floor = new BoardLighting({ width: 20, height: 20, rooms: {} }, []);
    floor.update([10, 10], [1, 0], 'A', 0);
    return [[13, 10], [7, 10], [10, 13], [10, 7]].map(([x, y]) => floor.sample(x, y));
  });
  assert.ok(new Set(shape).size >= 3 && shape[0] > shape[1] + 0.15, JSON.stringify(shape));
  for (const [i, page] of [viewer, second].entries()) {
    await page.screenshot({ path: screenshots + `/lantern-session-${i + 1}.png` });
  }

  const actionResponse = action => viewer.waitForResponse(response => response.url().endsWith('/action') &&
    response.request().postDataJSON()?.action === action);
  const [rollResponse] = await Promise.all([
    actionResponse('roll'), viewer.getByRole('button', { name: 'Roll movement die' }).tap(),
  ]);
  assert.equal(rollResponse.status(), 200);
  const result = await rollResponse.json();
  const die = viewer.locator('.movement-die.throwing .die-cube');
  await die.waitFor();
  assert.equal(await die.getAttribute('data-value'), String(result.me.die));
  const destinationTile = '19,13';
  assert.ok(Object.hasOwn(result.me.routes, destinationTile));
  const target = viewer.locator(`[data-tile="${destinationTile}"]`);
  await target.waitFor();
  const [movement] = await Promise.all([actionResponse('move'), target.tap()]);
  assert.equal(movement.status(), 200);
  assert.equal((await movement.json()).me.position, destinationTile);
  await target.waitFor({ state: 'detached' });
  await viewer.locator('.stage.walking').waitFor({ state: 'hidden' });
  const movedLight = await sample(viewer, points);
  assert.ok(movedLight[4] > hostLight[4] + 8 && movedLight[0] < hostLight[0], JSON.stringify({ movedLight, hostLight }));
  const unaffected = await sample(second, points);
  assert.ok(unaffected.every((value, index) => Math.abs(value - peerLight[index]) < 5), JSON.stringify({ unaffected, peerLight }));
  await viewer.screenshot({ path: screenshots + '/lantern-after-move-mobile.png' });

  const advance = async state => {
    await act(state.players.findIndex(p => p.id === state.active), 'end');
    return read(0);
  };
  let observed = await read(0);
  while (observed.active !== runner) observed = await advance(observed);
  await act(runnerSeat, 'roll');
  await act(runnerSeat, 'move', { to: started.me.position });
  const blind = await read(0);
  assert.equal(Object.hasOwn(blind.players[runnerSeat], 'position'), false);
  assert.equal(Object.hasOwn(blind.players[runnerSeat], 'piece'), false);
  assert.equal(blind.me.travel, null);
  const actualLocation = (await read(runnerSeat)).me.position;
  assert.equal(actualLocation, started.me.position);
  assert.ok(graph.awareness(blind.me.position, blind.routing, false).has(actualLocation));
  await token.waitFor({ state: 'detached' });
  await self.waitFor({ state: 'attached' });
  await viewer.reload();
  await self.waitFor({ state: 'attached' });
  assert.equal(await token.count(), 0);
  assert.equal(Object.hasOwn((await read(0)).players[runnerSeat], 'position'), false);

  let status = await read(0);
  while (status.phase === 'turn') status = await advance(status);
  assert.equal(status.phase, 'discussion');
  assert.equal(status.players[runnerSeat].position, actualLocation);
  await token.waitFor({ state: 'attached' });
  await contexts[0].setOffline(true);
  await token.waitFor({ state: 'detached' });
  await self.waitFor({ state: 'attached' });
  await contexts[0].setOffline(false);
  await token.waitFor({ state: 'attached' });
  assert.equal((await read(0)).players.filter(p => p.position).length, 6);
  await viewer.screenshot({ path: screenshots + '/lantern-conference-mobile.png' });
  await wait(Math.max(status.deadline - Date.now() + 250, 50));
  status = await read(0);
  assert.equal(status.phase, 'voting');
  status = await act(0, 'vote', { target: runner });
  await wait(Math.max(status.deadline - Date.now() + 250, 50));
  status = await read(0);
  assert.equal(status.phase, 'testimony');
  assert.equal(status.conference.witness, runner);
  await act(runnerSeat, 'testify');
  status = await read(0);
  assert.equal(status.phase, 'turn');
  assert.equal(Object.hasOwn(status.players[runnerSeat], 'position'), false);
  await token.waitFor({ state: 'detached' });
  await self.waitFor({ state: 'attached' });
  assert.equal(await viewer.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
  assert.deepEqual(errors, []);
});

test('Back Office Flood Lights announce activation and anonymous exposure on desktop and mobile', { timeout: 450_000 }, async t => {
  await mkdir(screenshots, { recursive: true });
  const browser = await chromium.launch({
    executablePath, headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  t.after(() => browser.close());
  const contexts = await Promise.all(Array.from({ length: 6 }, (_, i) => browser.newContext(i === 2
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }
    : { viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })));
  await Promise.all(contexts.map(context => api(context, '/api/auth/local', {})));
  const { code } = await api(contexts[0], '/api/lobbies', {});
  const path = '/api/lobbies/' + code;
  const read = seat => api(contexts[seat], path);
  const act = async (seat, action, params = {}) => {
    const { epoch, me } = await read(seat);
    return api(contexts[seat], path + '/action', { ...params, action, epoch, seq: me.seq });
  };
  for (let seat = 0; seat < contexts.length; seat++) {
    if (seat) await api(contexts[seat], path + '/join', {});
    await act(seat, 'ready', { ready: true });
  }
  const started = await act(0, 'start');
  assert.deepEqual([started.map.width, started.map.height], [35, 33]);
  const [office, mobile, desktop] = await Promise.all([0, 2, 3].map(seat => contexts[seat].newPage()));
  const viewers = [mobile, desktop];
  const open = origin + '/?lobby=' + code;
  const errors = [];
  await Promise.all([office, ...viewers].map(async page => {
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(open);
  }));
  for (const page of [office, ...viewers]) {
    await page.bringToFront();
    await page.locator('.tabletop-surface[data-board-art="full"]').waitFor({ timeout: 65_000 });
  }
  const graph = makeBoard(EXPANDED_MAP);
  const runner = started.players[1].id;
  const token = page => page.locator(`.piece[data-player="${runner}"]`);
  const approach = '5,13';
  const lit = '5,12';
  let activated;
  for (let turn = 0; turn < 125 && !activated; turn++) {
    let state = await read(0);
    if (state.phase === 'discussion' || state.phase === 'voting') {
      await wait(Math.max(50, state.deadline - Date.now() + 200));
      continue;
    }
    if (state.phase === 'testimony') {
      const witness = state.players.findIndex(player => player.id === state.conference.witness);
      await act(witness, 'testify');
      continue;
    }
    const seat = started.players.findIndex(player => player.id === state.active);
    if (seat === 0 || seat === 1) {
      state = await act(seat, 'roll');
      const to = destination(graph, state, seat === 0 ? 'office' : cell => cell === approach);
      if (to) state = await act(seat, 'move', { to });
    }
    if (seat === 0 && state.me.actions.includes('WEST') && (await read(1)).me.position === approach) {
      const controls = office.getByRole('group', { name: 'Flood Lights' });
      await controls.getByRole('button', { name: 'East Wing', exact: true }).waitFor();
      const result = office.waitForResponse(response => response.url().endsWith('/action') &&
        response.request().postDataJSON()?.option === 'WEST');
      await controls.getByRole('button', { name: 'West Wing', exact: true }).click();
      activated = (await (await result).json()).lights;
      if (!activated) {
        assert.match((await read(0)).me.feedback, /failed/);
        for (const watcher of [2, 3]) assert.equal((await read(watcher)).lights, null);
      }
    }
    if (!activated) await act(seat, 'end');
  }
  assert.ok(activated, 'a Back Office attempt lit the West Wing');
  assert.equal(activated.wing, 'WEST');
  assert.equal(activated.turnsRemaining, 6);
  for (const page of viewers) {
    await page.getByText('FLOOD LIGHTS ACTIVATED · West Wing', { exact: true }).waitFor();
    await page.getByText('Flood Lights · West Wing · 6 turns left', { exact: true }).waitFor();
    assert.equal(await token(page).count(), 0);
  }
  await act(0, 'end');
  await act(1, 'roll');
  await act(1, 'move', { to: lit });
  for (const watcher of [2, 3]) {
    const state = await read(watcher);
    assert.equal(state.players[1].position, lit);
    assert.equal(state.lights.turnsRemaining, 5);
    assert.deepEqual(Object.keys(state.lights.exposure).sort(), ['id', 'remainingMs']);
    assert.equal(state.me.travel, null);
  }
  await Promise.all(viewers.map(async page => {
    await page.getByText('PLAYER EXPOSED', { exact: true }).waitFor();
    await token(page).and(page.locator('.exposed')).waitFor({ state: 'attached' });
  }));
  for (const [index, page] of viewers.entries()) {
    try {
      await page.screenshot({
        path: screenshots + `/flood-lights-${index === 0 ? 'mobile' : 'desktop'}.png`,
        scale: 'css', timeout: 8_000,
      });
    } catch (error) { t.diagnostic(`Flood Lights screenshot: ${error.message}`); }
  }
  await Promise.all(viewers.map(async page => {
    await page.getByText('PLAYER EXPOSED', { exact: true }).waitFor({ state: 'hidden' });
    await token(page).and(page.locator('.exposed')).waitFor({ state: 'attached' });
  }));
  await mobile.reload();
  await token(mobile).and(mobile.locator('.exposed')).waitFor({ state: 'attached' });
  assert.equal(await mobile.getByText('PLAYER EXPOSED', { exact: true }).count(), 0);
  for (const seat of [1, 2, 3, 4, 5]) await act(seat, 'end');
  let expired = await read(2);
  if (expired.phase === 'discussion') {
    await wait(Math.max(50, expired.deadline - Date.now() + 200));
    expired = await read(2);
    assert.equal(expired.phase, 'voting');
    await wait(Math.max(50, expired.deadline - Date.now() + 200));
    expired = await read(2);
    assert.equal(expired.phase, 'testimony');
    await act(expired.players.findIndex(player => player.id === expired.conference.witness), 'testify');
    expired = await read(2);
  }
  assert.equal(expired.lights, null);
  assert.equal(Object.hasOwn(expired.players[1], 'position'), false);
  await Promise.all(viewers.map(async page => {
    await token(page).waitFor({ state: 'detached' });
    await page.locator('.flood-status').waitFor({ state: 'hidden' });
  }));
  await mobile.reload();
  await mobile.locator('.piece.mine').waitFor({ state: 'attached' });
  assert.equal(await token(mobile).count(), 0);
  let relit;
  for (let attempt = 0; attempt < 10 && !relit; attempt++) {
    await act(0, 'roll');
    relit = (await act(0, 'room', { option: 'WEST' })).lights;
    if (relit) break;
    for (const seat of [0, 1, 2, 3, 4, 5]) await act(seat, 'end');
    let state = await read(0);
    for (const phase of ['discussion', 'voting']) {
      if (state.phase !== phase) break;
      await wait(Math.max(50, state.deadline - Date.now() + 200));
      state = await read(0);
    }
    if (state.phase === 'testimony') {
      await act(state.players.findIndex(player => player.id === state.conference.witness), 'testify');
    }
  }
  assert.ok(relit, 'the West Wing lights up again with the runner standing on a lit tile');
  await Promise.all(viewers.map(page => token(page).and(page.locator('.exposed')).waitFor({ state: 'attached' })));
  await act(0, 'end');
  await act(1, 'roll');
  await act(1, 'move', { to: approach });
  for (const watcher of [2, 3]) {
    const state = await read(watcher);
    assert.equal(state.lights.wing, 'WEST');
    assert.equal(state.lights.turnsRemaining, 5);
    assert.equal(Object.hasOwn(state.players[1], 'position'), false);
  }
  await Promise.all(viewers.map(page => token(page).waitFor({ state: 'detached' })));
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
  assert.deepEqual(errors, []);
});

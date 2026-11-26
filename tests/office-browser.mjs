import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { cell, makeBoard } from '../server/board.js';
import { EXPANDED_MAP, LEGACY_MAP } from '../server/maps.js';
import { matchesOfficeAsset } from '../public/office-art.js';

const origin = process.env.KAU_BASE_URL || 'http://127.0.0.1:8787';
const results = process.env.KAU_ARTIFACTS || 'artifacts';

function frame(map, routing) {
  const graph = makeBoard(map);
  const [x, y, fromX, fromY] = map.doors.office[routing][0];
  const position = cell(fromX, fromY);
  const destination = cell(x, y);
  const routes = graph.routes(position, 1, routing, true);
  assert.deepEqual(routes[destination], [destination]);
  assert.equal(graph.routes(position, 1, routing === 'A' ? 'B' : 'A', true)[destination], undefined);
  return { destination, view: {
    map: graph.publicMap, routing, passageOpen: true, phase: 'turn',
    players: [{ id: 'self', character: 'Sparrow', position }],
    me: { id: 'self', position, routes },
  } };
}

test('Back Office renders its approved model and keeps grid controls on both maps', { timeout: 55000 }, async t => {
  await mkdir(results, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH, headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  t.after(() => browser.close());
  for (const mobile of [false, true]) {
    const device = mobile ? 'mobile' : 'desktop';
    const context = await browser.newContext(mobile
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }
      : { viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && /shader|violates|couldn.t load texture|cannot load/i.test(message.text())) {
        errors.push(message.text());
      }
    });
    const enter = async (map, routing) => {
      const { destination, view } = frame(map, routing);
      await page.goto(origin);
      await page.getByRole('button', { name: 'Enter local playtest' }).waitFor();
      await page.evaluate(async data => {
        const { Board } = await import('/board.js');
        const board = new Board(data, target => { window.selected = target; });
        window.officeBoard = board;
        document.body.replaceChildren(board.root);
        board.root.style.maxWidth = '1120px';
        board.root.style.margin = '0 auto';
      }, view);
      const center = page.getByRole('button', { name: 'Center on your piece' });
      await center[mobile ? 'tap' : 'click']();
      return page.locator(`[data-tile="${destination}"]`);
    };
    for (const [map, routing] of [[EXPANDED_MAP, 'A'], [LEGACY_MAP, 'B']]) {
      assert.ok(matchesOfficeAsset(map));
      const target = await enter(map, routing);
      await page.locator('.tabletop-surface[data-office="model"]').waitFor({ state: 'attached' });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const stage = page.locator('.stage');
      const snap = () => stage.screenshot({ animations: 'disabled', timeout: 10000 });
      const first = await snap();
      const turn = page.getByRole('button', { name: 'Rotate right' });
      for (let turnCount = 0; turnCount < 4; turnCount++) {
        await turn[mobile ? 'tap' : 'click']();
        await page.evaluate(() => new Promise(requestAnimationFrame));
      }
      assert.ok((await snap()).length > 10000);
      await target[mobile ? 'tap' : 'click']();
      assert.equal(await page.evaluate(() => window.selected), await target.getAttribute('data-tile'));
      await page.locator('.tabletop-surface[data-office="model"]').waitFor({ state: 'attached' });
      if (map === EXPANDED_MAP) {
        await stage.screenshot({ path: `${results}/board-back-office-${device}.png` });
        await page.route('**/tabletop/back-office/room.glb', route => route.abort());
        const fallbackTarget = await enter(map, routing);
        await page.locator('.tabletop-surface[data-office="fallback"]').waitFor({ state: 'attached' });
        const fallback = await snap();
        assert.notDeepEqual(first, fallback);
        await fallbackTarget[mobile ? 'tap' : 'click']();
        assert.equal(await page.evaluate(() => window.selected), await fallbackTarget.getAttribute('data-tile'));
        await page.unroute('**/tabletop/back-office/room.glb');
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

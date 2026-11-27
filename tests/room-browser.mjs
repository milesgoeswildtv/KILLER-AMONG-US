import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { cell, makeBoard } from '../server/board.js';
import { EXPANDED_MAP, LEGACY_MAP } from '../server/maps.js';
import { matchesRoomAsset } from '../public/room-art.js';

const origin = process.env.KAU_BASE_URL || 'http://127.0.0.1:8787';
const results = process.env.KAU_ARTIFACTS || 'artifacts';

function frame(map, room, routing) {
  const graph = makeBoard(map);
  const [x, y, fromX, fromY] = map.doors[room][routing][0];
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

test('furnished rooms retain doorway controls and receive the personal lantern', { timeout: 240000 }, async t => {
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
    await page.route('**/generated/headquarters-scene.js', route => route.abort());
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && /shader|violates|couldn.t load texture|cannot load/i.test(message.text())) {
        errors.push(message.text());
      }
    });
    const enter = async (map, room, routing) => {
      const { destination, view } = frame(map, room, routing);
      await page.goto(origin);
      await page.getByRole('button', { name: 'Enter local playtest' }).waitFor();
      await page.evaluate(async data => {
        const { Board } = await import('/board.js');
        const board = new Board(data, target => { window.selected = target; });
        window.testBoard = board;
        document.body.replaceChildren(board.root);
        board.root.style.maxWidth = '1120px';
        board.root.style.margin = '0 auto';
      }, view);
      const center = page.getByRole('button', { name: 'Center on your piece' });
      await center[mobile ? 'tap' : 'click']();
      return page.locator(`[data-tile="${destination}"]`);
    };
    for (const [map, room, routing] of [[EXPANDED_MAP, 'office', 'A'], [LEGACY_MAP, 'office', 'B'],
      [EXPANDED_MAP, 'vault', 'A'], [EXPANDED_MAP, 'vault', 'B']]) {
      assert.ok(matchesRoomAsset(map, room));
      const target = await enter(map, room, routing);
      const model = page.locator(`.tabletop-surface[data-${room}="model"]`);
      await model.waitFor({ state: 'attached' });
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
      await model.waitFor({ state: 'attached' });
      if (map === EXPANDED_MAP && routing === 'A') {
        if (room === 'vault') {
          const brightness = await page.evaluate(() => {
            const board = window.testBoard;
            const { scene, renderedCamera: camera, view } = board;
            const x = 4.5;
            const y = 3.5;
            const [px, py] = camera.point(x, y).map(p => Math.round(p * scene.pixelRatio));
            const sample = lamp => {
              scene.draw(camera, view, [], true, lamp, [1, 0], 0);
              const rgba = scene.context.getImageData(px - 2, py - 2, 5, 5).data;
              let sum = 0;
              for (let i = 0; i < rgba.length; i += 4) sum += rgba[i] * 0.21 + rgba[i + 1] * 0.72 + rgba[i + 2] * 0.07;
              return sum / 25;
            };
            return { nearby: sample([x, y]), remote: sample([19, 14]) };
          });
          assert.ok(brightness.nearby > brightness.remote + 30, JSON.stringify(brightness));
          await page.evaluate(() => {
            window.testBoard.sceneDirty = true;
            window.testBoard.invalidate();
          });
        }
        const folder = room === 'office' ? 'back-office' : room;
        await stage.screenshot({ path: `${results}/board-${folder}-${device}.png` });
        const pattern = `**/tabletop/${folder}/room.glb`;
        await page.route(pattern, route => route.abort());
        const fallbackTarget = await enter(map, room, routing);
        await page.locator(`.tabletop-surface[data-${room}="fallback"]`).waitFor({ state: 'attached' });
        const fallback = await snap();
        assert.notDeepEqual(first, fallback);
        await fallbackTarget[mobile ? 'tap' : 'click']();
        assert.equal(await page.evaluate(() => window.selected), await fallbackTarget.getAttribute('data-tile'));
        await page.unroute(pattern);
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { makeBoard } from '../server/board.js';
import { EXPANDED_MAP } from '../server/maps.js';

const origin = process.env.KAU_BASE_URL || 'http://127.0.0.1:8787';
const results = process.env.KAU_ARTIFACTS || 'artifacts';

test('nine-room renderer preserves desktop/mobile darkness, exact spotlight tiles and fallback', { timeout: 150000 }, async t => {
  await mkdir(results, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH, headless: true,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  t.after(() => browser.close());
  const graph = makeBoard(EXPANDED_MAP);
  for (const mobile of [false, true]) {
    const label = mobile ? 'mobile' : 'desktop';
    const context = await browser.newContext(mobile
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }
      : { viewport: { width: 1440, height: 960 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    const assets = new Set();
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && /shader|violates/i.test(message.text())) errors.push(message.text());
    });
    page.on('response', response => {
      if (response.ok() && response.url().endsWith('.glb')) assets.add(response.url());
    });
    const position = '8,4';
    const view = { map: graph.publicMap, routing: 'A', passageOpen: true, phase: 'turn',
      players: [{ id: 'self', character: 'Sparrow', position }],
      me: { id: 'self', position, routes: graph.routes(position, 1, 'A', true) } };
    const mount = async () => {
      await page.goto(origin);
      await page.evaluate(async state => {
        const { Board } = await import('/board.js');
        window.headquarters = new Board(state, target => { window.picked = target; });
        document.body.replaceChildren(window.headquarters.root);
      }, view);
    };
    await mount();
    const surface = page.locator('.tabletop-surface[data-board-art="full"]');
    await surface.waitFor({ state: 'attached' });
    assert.equal(await surface.getAttribute('data-board-lod'), mobile ? 'lod1' : 'lod0');
    assert.equal(assets.size, 12);
    for (const key of ['after', 'workshop', 'kitchen', 'back']) assert.ok([...assets].some(url => url.includes('/'+key+'-')));
    const gaps = await page.evaluate(({ west, east }) => {
      const { scene, camera, view } = window.headquarters;
      // Measure installed WebGL art on the same board projection as the game.
      // Look along the parallel choke partitions so an adjacent wall cannot
      // obscure a tile center that the spotlight correctly paints.
      const originalAngle = camera.angle;
      camera.angle = 0;
      const zoom = scene.width < 600 ? 1.05 : 1.16;
      camera.zoom = zoom;
      const projection = camera.transform;
      const sample = ([x,z]) => {
        const [a,b] = projection.point(x, z, 0.012).map(x => Math.round(x * scene.pixelRatio));
        const v = scene.context.getImageData(a, b, 1, 1).data;
        return Math.round(v[0] * .21 + v[1] * .72 + v[2] * .07);
      };
      const points = [...west, ...east].map(p => p.split(',').map(Number).map(v => v - .5));
      points.push([6.5,10.5],[30.5,23.5],[10.5,10.5],[27.5,10.5],[4.5,3.5]);
      const draw = (tiles, lamp, routing='A') => {
        scene.draw(projection, { ...view, routing, lights: { tiles } }, [], true, lamp, [1,0], 0);
        return points.map(sample);
      };
      const off = draw([], [17.5,16.5]);
      const onWest = draw(west, [17.5,16.5]);
      const onEast = draw(east, [17.5,16.5]);
      const own = draw([], [10.5,10.5]);
      const room = draw([], [4.5,3.5]);
      const gatePixels = routing => {
        const p = camera.transform;
        scene.draw(p, { ...view, routing }, [], true, [6.5,3.5], [1,0], 0);
        const [x,y] = p.point(7, 3.5, 0.18).map(v => Math.round(v*scene.pixelRatio));
        return Array.from(scene.context.getImageData(x-2,y-2,5,5).data);
      };
      camera.angle = originalAngle;
      camera.focus = [7,3.5];
      camera.zoom=2.6;
      const routeA = gatePixels('A'), routeB = gatePixels('B');
      const gateChanges = routeA.some((n,i)=>Math.abs(n - routeB[i])>6);
      camera.fit();
      window.headquarters.sceneDirty = true;
      window.headquarters.invalidate();
      return { off, onWest, onEast, own, room, gateChanges };
    }, { west: [...graph.spotlight.WEST], east: [...graph.spotlight.EAST] });
    assert.ok(gaps.own[18] > gaps.off[18] + 25 && gaps.off[18] < 30, JSON.stringify(gaps));
    assert.ok(gaps.room[20] > gaps.off[20] + 25, JSON.stringify(gaps));
    for (let tile = 0; tile < 16; tile++) {
      const applies = tile < 8 ? gaps.onWest : gaps.onEast;
      const elsewhere = tile < 8 ? gaps.onEast : gaps.onWest;
      assert.ok(applies[tile] > gaps.off[tile] + 35, JSON.stringify({tile,gaps}));
      assert.ok(Math.abs(elsewhere[tile] - gaps.off[tile]) < 5, JSON.stringify({tile,gaps}));
    }
    for (const outside of [16,17]) {
      assert.equal(gaps.onWest[outside], gaps.off[outside]);
      assert.equal(gaps.onEast[outside], gaps.off[outside]);
    }
    assert.equal(gaps.gateChanges, true);
    const gesture = mobile ? 'tap' : 'click';
    for (let i=0;i<4;i++) await page.getByRole('button',{ name: 'Rotate right' })[gesture]();
    await page.getByRole('button', { name: 'Center on your piece' })[gesture]();
    await page.locator('[data-tile="7,4"]')[gesture]();
    assert.equal(await page.evaluate(() => window.picked), '7,4');
    await page.getByRole('button', { name: 'Fit', exact: true })[gesture]();
    await page.locator('.stage').screenshot({ path: `${results}/hq-nine-${label}.png` });
    assert.deepEqual(errors, []);
    if (!mobile) {
      await page.route('**/tabletop/headquarters/kitchen-lod0.glb', route => route.abort());
      await mount();
      await page.locator('.tabletop-surface[data-board-art="fallback"]').waitFor({ state: 'attached' });
      await page.getByRole('button', { name: 'Center on your piece' }).click();
      await page.locator('[data-tile="7,4"]').click();
      assert.equal(await page.evaluate(() => window.picked), '7,4');
    }
    await context.close();
  }
});

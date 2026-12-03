import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { makeBoard } from '../server/board.js';
import { EXPANDED_MAP } from '../server/maps.js';

const origin = process.env.KAU_BASE_URL || 'http://127.0.0.1:8787';
const results = process.env.KAU_ARTIFACTS || 'artifacts';

test('nine-room renderer preserves desktop/mobile darkness, exact spotlight tiles and fallback', { timeout: 420000 }, async t => {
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
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, reducedMotion: 'reduce' }
      : { viewport: { width: 1120, height: 760 }, reducedMotion: 'reduce' });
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
        const { el } = await import('/ui.js');
        document.body.replaceChildren(el('main', { class: 'desk' },
          el('div', { class: 'desk-grid' }, window.headquarters.root, el('aside'))));
      }, view);
    };
    await mount();
    const surface = page.locator('.tabletop-surface[data-board-art="full"]');
    const capture = async name => {
      const data = await surface.evaluate(canvas => canvas.toDataURL().split(',')[1]);
      await writeFile(`${results}/${name}-${label}.png`, Buffer.from(data, 'base64'));
    };
    await surface.waitFor({ state: 'attached' });
    assert.equal(await surface.getAttribute('data-board-lod'), mobile ? 'lod1' : 'lod0');
    assert.equal(assets.size, 11);
    for (const key of ['after', 'workshop', 'kitchen', 'back']) assert.ok([...assets].some(url => url.endsWith('/environment/'+key+'.glb')));
    const gaps = await page.evaluate(async ({ west, east }) => {
      const { scene, view } = window.headquarters;
      const { projection: project } = await import('/board-camera.js');
      // Use a wide diagnostic projection to inspect every lighting zone
      // without adding a zoom control or widening the gameplay viewport.
      const projection = project(0, Math.min(scene.width, scene.height) / 36,
        [17.5, 16.5], scene.width, scene.height);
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
      // Measure the underlying environmental light as well as the visible
      // gold tile overlay. Expiry must restore the exact original shading.
      draw(west, [17.5,16.5]);
      const firstWest = points[0];
      const flooded = scene.lighting.sample(...firstWest);
      const restored = draw([], [17.5,16.5]);
      const afterFlood = scene.lighting.sample(...firstWest);
      const gatePixels = routing => {
        const p = project(0, projection.scale * 3, [7, 3.5], scene.width, scene.height);
        scene.draw(p, { ...view, routing }, [], true, [6.5,3.5], [1,0], 0);
        const [x,y] = p.point(7, 3.5, 0.18).map(v => Math.round(v*scene.pixelRatio));
        return Array.from(scene.context.getImageData(x-2,y-2,5,5).data);
      };
      const routeA = gatePixels('A'), routeB = gatePixels('B');
      const gateChanges = routeA.some((n,i)=>Math.abs(n - routeB[i])>6);
      window.headquarters.sceneDirty = true;
      window.headquarters.invalidate();
      return { off, onWest, onEast, own, room, flooded, restored, afterFlood, gateChanges };
    }, { west: [...graph.spotlight.WEST], east: [...graph.spotlight.EAST] });
    assert.ok(gaps.off[18] < gaps.own[18] * .35, JSON.stringify(gaps));
    assert.ok(gaps.room[20] > gaps.off[20] * 1.65 && gaps.off[20] > 7, JSON.stringify(gaps));
    assert.ok(gaps.flooded > .65 && gaps.afterFlood === 0, JSON.stringify(gaps));
    assert.deepEqual(gaps.restored, gaps.off);
    for (let tile = 0; tile < 16; tile++) {
      const applies = tile < 8 ? gaps.onWest : gaps.onEast;
      const elsewhere = tile < 8 ? gaps.onEast : gaps.onWest;
      assert.ok(applies[tile] > gaps.off[tile] + 22, JSON.stringify({tile,gaps}));
      assert.ok(Math.abs(elsewhere[tile] - gaps.off[tile]) < 5, JSON.stringify({tile,gaps}));
    }
    for (const outside of [16,17]) {
      assert.equal(gaps.onWest[outside], gaps.off[outside]);
      assert.equal(gaps.onEast[outside], gaps.off[outside]);
    }
    assert.equal(gaps.gateChanges, true);
    const gesture = mobile ? 'tap' : 'click';
    for (let i = 0; i < 4; i++) {
      await page.getByRole('button', { name: 'Rotate right' })[gesture]();
      await page.evaluate(() => new Promise(requestAnimationFrame));
      await page.locator('[data-tile="7,4"]')[gesture]();
      assert.equal(await page.evaluate(() => {
        const picked = window.picked;
        window.picked = null;
        return picked;
      }), '7,4');
    }
    await capture('hq-nine');
    const arrival = graph.anchor('back');
    assert.deepEqual(graph.routes('7,4', 1, 'A', true)[arrival], [arrival]);
    const crawl = Object.keys(graph.routes(arrival, 1, 'A', false))[0];
    const transition = await page.evaluate(async ({ arrival, crawl }) => {
      const board = window.headquarters;
      const { cellCenter } = await import('/board-camera.js');
      const position = '7,4';
      const view = { ...board.view, active: 'self', players: [
        { id: 'self', character: 'Sparrow', position },
        { id: 'hidden', character: 'Protocol' },
      ], me: { id: 'self', position, routes: {} } };
      board.update(view);
      await new Promise(requestAnimationFrame);
      board.motion = { matches: false };
      const walking = board.animate({ from: position, path: [arrival] });
      const middle = board.walk.started + 158 * 3 / 2;
      const before = board.walkPose(middle - 1);
      const after = board.walkPose(middle + 1);
      board.update({ ...view, players: [{ ...view.players[0], position: arrival }, view.players[1]],
        me: { ...view.me, position: arrival, distress: [{ direction: 'northwest', turn: 1 }],
          vision: { kind: 'downed', reach: 18 } } });
      await walking;
      const downed = { ...board.view, me: { ...board.view.me, status: 'downed', routes: { [crawl]: [crawl] } } };
      board.update(downed);
      const crawling = board.animate({ from: arrival, path: [crawl] });
      const underway = board.walkPose(board.walk.started + 79);
      board.update({ ...downed, players: [{ ...downed.players[0], position: crawl }, downed.players[1]],
        me: { ...downed.me, position: crawl, routes: {} } });
      await crawling;
      return {
        crawling: !underway.passage && underway.point.every((coordinate, i) =>
          coordinate === (cellCenter(arrival)[i] + cellCenter(crawl)[i]) / 2),
        origin: before.point.join() === cellCenter(position).join() && before.curtain === 1,
        arrival: after.point.join() === cellCenter(arrival).join() && after.curtain === 1,
        private: board.stage.querySelectorAll('.piece').length === 1,
        distress: board.distress.textContent.trim(),
        cellsAcross: board.camera.width / board.renderedCamera.scale,
      };
    }, { arrival, crawl });
    assert.deepEqual(transition, { crawling: true, origin: true, arrival: true, private: true,
      distress: '↑Distress · northwest', cellsAcross: transition.cellsAcross });
    assert.ok(transition.cellsAcross <= 12 && transition.cellsAcross >= 8.5);
    await capture('passage-arrival');
    const effects = await page.evaluate(async () => {
      const board = window.headquarters;
      const { view, scene } = board;
      const position = '18,17';
      const quadrants = Object.fromEntries(['NW','NE','SW','SE'].map(name => [name, false]));
      const me = { id: 'self', position, routes: {}, vision: { kind: 'beam', reach: 11, cone: .86, heading: [1, 0] } };
      const local = { ...view, players: [{ id: 'self', character: 'Sparrow', position }],
        me: { ...me, role: 'Killer', traps: [position] } };
      const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      board.update({ ...local, power: { quadrants, rooms: {} } });
      await frame();
      const fields = [scene.lighting.sample(19.5, 16.5), scene.lighting.sample(15.5, 16.5)];
      const transform = board.renderedCamera.matrix.join();
      const pixel = () => {
        const [x,z] = board.renderedCamera.point(15.5, 16.5).map(p => Math.round(p * scene.pixelRatio));
        return [...scene.context.getImageData(x, z, 1, 1).data].slice(0,3).reduce((a,b) => a+b);
      };
      const dark = pixel();
      board.update({ ...local, power: { quadrants: { NW: true, NE: true, SW: true, SE: true }, rooms: {
        casino: { percent: 100 },
      } } });
      await frame();
      const owner = board.stage.querySelectorAll('.trap-marker').length;
      const powered = pixel();
      board.update({ ...board.view, me: { ...me, role: 'Survivor' } });
      await frame();
      return { fields, dark, powered, stable: transform === board.renderedCamera.matrix.join(),
        owner, nonOwner: board.stage.querySelectorAll('.trap-marker').length };
    });
    assert.ok(effects.fields[0] > effects.fields[1] + .15, JSON.stringify(effects));
    assert.ok(effects.powered > effects.dark && effects.stable, JSON.stringify(effects));
    assert.deepEqual([effects.owner, effects.nonOwner], [1, 0]);
    await capture('powered-flashlight');
    assert.deepEqual(errors, []);
    if (!mobile) {
      await page.route('**/tabletop/environment/kitchen.glb', route => route.abort());
      await mount();
      await page.locator('.tabletop-surface[data-board-art="fallback"]').waitFor({ state: 'attached' });
      await page.locator('[data-tile="7,4"]').click();
      assert.equal(await page.evaluate(() => window.picked), '7,4');
    }
    await context.close();
  }
});

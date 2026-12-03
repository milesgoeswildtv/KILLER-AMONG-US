import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { makeBoard, cell } from '../server/board.js';
import { EXPANDED_MAP } from '../server/maps.js';

const origin = process.env.KAU_BASE_URL || 'http://127.0.0.1:3000';
const output = process.env.KAU_ARTIFACTS || 'artifacts/hq-environment';
const geometry = makeBoard(EXPANDED_MAP);
const sizes = [
  ['mobile-portrait', 390, 844, true], ['mobile-landscape', 844, 390, true], ['tablet', 820, 1060, true],
  ['desktop', 1440, 900, false],
];
const roomTiles = {
  vault:'5,4', control:'19,4', high:'32,4', after:'5,17', casino:'19,17',
  kitchen:'32,17', workshop:'5,29', office:'19,30', back:'32,30',
};
const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
async function saveWorld(page, name) {
  const pixels = await page.locator('canvas.tabletop-surface').evaluate(canvas => canvas.toDataURL().split(',')[1]);
  await writeFile(`${output}/${name}.png`, Buffer.from(pixels, 'base64'));
}

test('production-intended HQ renders at 30° and hosts a fixed responsive match HUD', { timeout: 540_000 }, async t => {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  const errors = [];
  const recordErrors = page => {
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && /THREE|WebGL|shader/i.test(message.text())) errors.push(message.text());
    });
  };
  const setup = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  recordErrors(setup);
  await setup.goto(origin);
  await setup.getByRole('button', { name: 'Enter local playtest' }).click();
  await setup.getByRole('button', { name: 'Create lobby' }).click();
  await setup.getByRole('button', { name: 'Fill with bots' }).click();
  await setup.getByRole('button', { name: 'Remove bots' }).waitFor();
  await setup.getByRole('button', { name: 'Ready up' }).click();
  await setup.getByRole('button', { name: 'Start match' }).click();
  await setup.locator('[data-board-art="full"]').waitFor({ timeout: 55_000 });
  assert.equal(await setup.locator('.world-unit.mine').count(), 1);
  const lobbyURL = setup.url();
  const storageState = await setup.context().storageState();
  await setup.close();
  const checks = [];
  const requested = process.env.KAU_HQ_VIEWPORTS?.split(',');
  for (const [name,width,height,mobile] of sizes.filter(([name]) => !requested || requested.includes(name))) {
    const game = await browser.newPage({ viewport: {width,height}, isMobile: mobile, hasTouch: mobile,
      deviceScaleFactor: 1, reducedMotion: 'reduce', storageState });
    recordErrors(game);
    await game.goto(lobbyURL);
    await game.locator('[data-board-art="full"]').waitFor({ timeout: 55_000 });
    const metrics = await game.evaluate(() => {
      const box = selector => document.querySelector(selector)?.getBoundingClientRect().toJSON();
      const [a,b,c,d] = new DOMMatrix(document.querySelector('.hit-plane').style.transform).toFloat64Array()
        .filter((_,i) => [0,1,4,5].includes(i));
      return {
        tilt: Math.atan2(Math.hypot(b,d), Math.hypot(a,c)) * 180 / Math.PI,
        floorRatio: Math.hypot(b,d) / Math.hypot(a,c),
        stage: box('.stage'), end: [...document.querySelectorAll('button')].find(node => node.textContent === 'End turn')?.getBoundingClientRect().toJSON(),
        height: window.innerHeight, width: window.innerWidth,
        documentHeight: document.documentElement.scrollHeight, documentWidth: document.documentElement.scrollWidth,
        hud: box('.game-hud'), command: box('.game-command'),
      };
    });
    assert.ok(Math.abs(metrics.floorRatio - .5) < .002, JSON.stringify(metrics));
    assert.ok(metrics.documentHeight <= height + 1 && metrics.documentWidth <= width + 1, JSON.stringify(metrics));
    assert.ok(metrics.stage.height > height * .64 && metrics.stage.width >= width - 2, JSON.stringify(metrics));
    assert.ok(metrics.command.bottom <= height + 1 && metrics.hud.top >= 0, JSON.stringify(metrics));
    if (metrics.end) assert.ok(metrics.end.x >= 0 && metrics.end.right <= width + 1 && metrics.end.bottom <= height + 1);
    await game.screenshot({ path: `${output}/gameplay-${name}.png`, scale: 'css', timeout: 90_000 });
    checks.push({ name, cameraElevation: 30, width, height, stage: metrics.stage, command: metrics.command });
    if (name === 'desktop') {
      await game.getByText('Objectives', { exact: true }).click();
      await game.getByRole('heading', { name: /HQ power/ }).waitFor();
      await game.keyboard.press('Escape');
      await game.getByRole('heading', { name: /HQ power/ }).waitFor({ state: 'hidden' });
    }
    await game.close();
  }

  if (process.env.KAU_HUD_ONLY === '1') {
    assert.deepEqual(errors, []);
    await writeFile(`${output}/hud-checks.json`, JSON.stringify({checks,errors},null,2)+'\n');
    return;
  }

  // The art camera fixture reads the real renderer and geometry. It lives in
  // this QA test only and never provides a full-board gameplay camera.
  const art = await browser.newPage({ viewport: { width: 1120, height: 760 }, reducedMotion: 'reduce' });
  recordErrors(art);
  await art.goto(origin);
  await art.evaluate(async ({ map }) => {
    const [{ Board }, { el }] = await Promise.all([import('/board.js'), import('/ui.js')]);
    window.artState = (position, routes = {}, others = []) => {
      const self = { id: 'local', character: 'Kass', position };
      return { map, active: 'local', phase: 'turn', routing: 'A', passageOpen: true, players: [self, ...others],
        me: { ...self, routes } };
    };
    window.art = new Board(artState('19,17'), to => window.pickedTile = to);
    document.body.classList.add('in-match');
    document.body.replaceChildren(el('main', { class: 'gameplay-shell' },
      el('div'), art.root, el('div')));
  }, { map: geometry.publicMap });
  await art.locator('[data-board-art="full"]').waitFor({ timeout: 55_000 });
  for (const [name,position] of Object.entries(roomTiles)) {
    await art.evaluate(async position => {
      window.art.update(artState(position));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, position);
    await saveWorld(art, `room-${name}`);
  }
  for (const [name,position] of Object.entries({ 'approach-afterhours':'5,12', 'control-conduit':'17,8',
    'vault-perimeter':'3,3', 'casino-runner':'15,17' })) {
    await art.evaluate(async position => {
      window.art.update(artState(position));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, position);
    await saveWorld(art, `corridor-${name}`);
  }
  const self = '19,17';
  const to = '20,17';
  const routes = geometry.routes(self, 1, 'A', true);
  assert.ok(routes[to]);
  await art.evaluate(async ({ self,routes }) => {
    window.art.update(artState(self, routes, [{ id:'unseen', character:'Sam' }]));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, { self,routes });
  for (let i=0; i<4; i++) {
    await art.locator(`[data-tile="${to}"]`).click();
    assert.equal(await art.evaluate(() => window.pickedTile), to);
    await saveWorld(art, `rotation-${i*90}`);
    await art.getByRole('button',{ name:'Rotate right' }).click();
    await art.evaluate(frame);
  }
  const marker = await art.evaluate(() => [...art.stage.querySelectorAll('.world-unit')].map(node => node.dataset.player));
  assert.deepEqual(marker,['local']);
  await art.evaluate(async () => {
    window.art.update(artState('19,17', {}, [
      {id:'authorized-red',character:'Greatlegs',position:'17,17'},
      {id:'authorized-dark',character:'Noah Buddy',position:'20,16'},
    ]));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const identifiers = await art.locator('.world-unit').evaluateAll(nodes => nodes.map(node => node.dataset.player));
  assert.equal(identifiers.length,3);
  await art.locator('.stage').screenshot({ path: `${output}/authorized-character-units.png` });

  // Pick the candidate with the largest rendered response to a contextual
  // cutaway. Both images use the same room, furniture and camera projection.
  const occlusion = await art.evaluate(async () => {
    const { cellCenter } = await import('/board-camera.js');
    const set = async position => {
      art.update(artState(position));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const point = cellCenter(position);
      const units = [{ id:'local', character:'Kass', x:point[0], z:point[1], mine:true, heading:[0,1] }];
      return cutaway => {
        art.scene.draw(art.renderedCamera, art.view, [], true, point, [0,1],0, { subject:point, units, cutaway });
        return art.scene.canvas.toDataURL();
      };
    };
    let best;
    for (const position of ['7,5','21,5','31,31']) {
      const draw = await set(position);
      const occluded = draw(false);
      const clear = draw(true);
      let score=0;
      for (let offset=0;offset<Math.min(clear.length,occluded.length);offset++) score+=Number(clear[offset]!==occluded[offset]);
      if (!best || score>best.score) best={position,score,occluded,clear};
    }
    return best;
  });
  assert.ok(occlusion.score > 0);
  for (const [label,key] of [['occlusion-closed','occluded'],['occlusion-cutaway','clear']]) {
    await writeFile(`${output}/${label}.png`, Buffer.from(occlusion[key].split(',')[1],'base64'));
  }

  const compare = await art.evaluate(async () => {
    const { projection } = await import('/board-camera.js');
    const { width, height } = art.scene;
    const heading = Math.PI / 4;
    const p = projection(heading, Math.min(width / 51, height / 30), [17.5,16.5], width,height);
    const view=artState('19,17');
    const lantern = [18.5, 16.5];
    const draw = (camera, lamp) => {
      art.scene.draw(camera, view, [], true, lamp, [.7, .7], 0);
      return art.scene.canvas.toDataURL().split(',')[1];
    };
    const match = projection(heading, art.renderedCamera.scale, lantern, width, height);
    return {
      'full-board-diagnostic': draw(p, lantern),
      'lighting-outside-lantern': draw(match, [4.5, 3.5]),
      'lighting-inside-lantern': draw(match, lantern),
    };
  });
  for (const [label,image] of Object.entries(compare)) {
    await writeFile(`${output}/${label}.png`, Buffer.from(image,'base64'));
  }
  assert.deepEqual(errors, []);
  await writeFile(`${output}/browser-checks.json`, JSON.stringify({ checks, occlusion:occlusion.position,
    picked:cell(20,17), roomCount:Object.keys(roomTiles).length, errors },null,2)+'\n');
  await art.close();
});

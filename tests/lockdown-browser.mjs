import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import test from 'node:test';
import { chromium } from 'playwright';
import { makeBoard } from '../server/board.js';
import { chooseDestination } from '../server/bot-navigation.js';
import { LOCKDOWN, STATIONS } from '../server/lockdown/config.js';

const origin = process.env.KAU_BASE_URL || 'http://127.0.0.1:8787';
const output = process.env.KAU_ARTIFACTS || 'artifacts/lockdown';
const board = makeBoard(LOCKDOWN.map);
const v2 = process.env.KAU_LOCKDOWN_V2 === '1';
const startGenerator = v2 ? 'operateGenerator' : 'activatePower';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function api(context, path, data) {
  const response = data ? await context.request.post(origin + path, { data, headers: { origin } }) :
    await context.request.get(origin + path);
  return { status: response.status(), value: response.status() === 204 ? null : await response.json() };
}

async function ok(context, path, data) {
  const { status, value } = await api(context, path, data);
  assert.ok(status === 200 || status === 201 || status === 204, JSON.stringify({ path, status, value }));
  return value;
}

test('six local Worker sessions restore all stations and escape through the hatch in the browser', { timeout: 420_000 }, async t => {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  const contexts = await Promise.all(Array.from({ length: 7 }, (_, i) => browser.newContext(i === 1 ?
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' } :
    { viewport: { width: 1440, height: 940 }, reducedMotion: 'reduce' })));
  await Promise.all(contexts.map(context => ok(context, '/api/auth/local', {})));
  const session = await ok(contexts[0], '/api/auth/session');
  assert.equal(session.mode, 'lockdown');
  assert.equal(session.rulesVersion ?? 1, v2 ? 2 : 1);
  const [desktop, mobile] = await Promise.all(contexts.slice(0,2).map(context => context.newPage()));
  const errors = [];
  for (const page of [desktop, mobile]) page.on('pageerror', error => errors.push(error.message));
  await desktop.goto(origin);
  await desktop.getByRole('button', { name: 'Create lobby' }).click();
  await desktop.getByRole('heading', { name: 'Lockdown lobby' }).waitFor();
  const code = new URL(desktop.url()).searchParams.get('lobby');
  const path = '/api/lobbies/' + code;
  const read = i => ok(contexts[i], path);
  const post = (i, snapshot, action, fields = {}) => api(contexts[i], path + '/action',
    { ...fields, action, epoch: snapshot.epoch, seq: snapshot.me.seq });
  const act = async (i, action, fields) => {
    const reply = await post(i, await read(i), action, fields);
    assert.equal(reply.status, 200, `${action}: ${JSON.stringify(reply.value)}`);
    return reply.value;
  };
  await mobile.goto(`${origin}/?lobby=${code}`);
  await mobile.getByRole('heading', { name: 'Lockdown lobby' }).waitFor();
  await Promise.all(contexts.slice(2, 6).map(context => ok(context, path + '/join', {})));
  assert.equal((await api(contexts[6], path)).status, 403);
  await Promise.all(contexts.slice(0,6).map((_,i) => act(i,'ready',{ ready:true })));
  await desktop.getByRole('button', { name: 'Start match' }).click();
  await desktop.locator('.gameplay-shell').waitFor();
  const started = await Promise.all(contexts.slice(0,6).map((_,i) => read(i)));
  assert.equal(started.filter(s=>s.me.role==='Killer').length, 1);
  const playerIds = started.map(s=>s.me.id);
  const duplicate = await Promise.all([post(0, started[0], 'roll'), post(0, started[0], 'roll')]);
  assert.deepEqual(duplicate.map(r=>r.status).sort(), [200,409]);
  const framing = new Map();
  const projection = page => page.locator('.hit-plane').evaluate(node => {
    const { a, b, c, d } = new DOMMatrix(node.style.transform);
    return [a, b, c, d, node.parentElement.clientWidth, node.parentElement.clientHeight];
  });
  for (const page of [desktop,mobile]) {
    await page.bringToFront();
    await page.getByText(/Round 1 · Power 0%/).waitFor();
    await page.locator('[data-board-art="full"]').waitFor({ timeout: 90_000 });
    assert.equal(await page.getByRole('heading', { name: 'Casebook' }).count(), 0);
    framing.set(page, await projection(page));
  }
  await mobile.screenshot({ path: `${output}/mobile-lockdown-start.png`, scale:'css', timeout:90_000 });
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  for (const snapshot of started) {
    assert.ok(snapshot.players.every(p => !Object.hasOwn(p,'role') && !Object.hasOwn(p,'hp') && !Object.hasOwn(p,'inventory')));
    assert.ok(!snapshot.library && !snapshot.conference && !snapshot.publicCase);
  }
  const hero = v2 ? (started[1].me.role === 'Survivor' ? 1 : 0) : (started[0].me.role === 'Survivor' ? 0 : 1);
  const assignments = Object.keys(STATIONS);
  const heroPage = hero === 0 ? desktop : mobile;
  const selector = page => page.locator('select[name="to"]');
  let usedMobileMove = false;
  let usedGeneratorButton = false;
  const hatchDistance = tile => {
    const [x,y] = tile.split(',').map(Number);
    const [tx,ty] = LOCKDOWN.hatchTile.split(',').map(Number);
    return Math.abs(x-tx)+Math.abs(y-ty);
  };
  for (let n=0;n<(v2 ? 210 : 150);n++) {
    const global = await read(hero);
    const i = playerIds.indexOf(global.active);
    assert.ok(i >= 0);
    let view = await read(i);
    if (view.me.generator?.working) {
      await act(i, 'end');
      continue;
    }
    if (!view.me.die) view=await act(i,'roll');
    const missing = Object.keys(STATIONS).filter(room=>view.power.rooms[room].percent===0);
    const actions=view.me.actions;
    if (actions.includes('escape') && i===hero) {
      await heroPage.bringToFront();
      await heroPage.getByRole('button', { name: 'Escape through the hatch' }).waitFor();
      await heroPage.getByText(/Round .* · Power 100%/).waitFor();
      await heroPage.locator('.hatch-marker').waitFor();
      await heroPage.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.deepEqual(await projection(heroPage), framing.get(heroPage));
      await heroPage.screenshot({ path: `${output}/powered-casino-hatch.png`, scale:'css', timeout:90_000 });
      await heroPage.getByRole('button', { name: 'Escape through the hatch' }).click();
      await heroPage.getByText('You escaped Full Tilt HQ.', { exact:true }).waitFor();
      assert.equal((await read(hero)).me.status,'escaped');
      break;
    }
    if (!actions.includes(startGenerator)) {
      let destination;
      if (missing.length) {
        const targets = v2 ? missing.filter(room => room === assignments[i]) : missing;
        destination = chooseDestination(view, board, targets, () => 0);
      }
      else if (i===hero && board.roomAt(view.me.position)==='casino') {
        destination=Object.keys(view.me.routes).filter(tile=>board.roomAt(tile)==='casino')
          .sort((a,b)=>hatchDistance(a)-hatchDistance(b))[0];
      } else if (i===hero) destination=chooseDestination(view,board,['casino'],()=>0);
      if (destination) {
        if (i===1 && !usedMobileMove) {
          await mobile.bringToFront();
          await selector(mobile).selectOption(destination);
          await mobile.getByRole('button', { name: 'Move', exact: true }).tap();
          for(let attempt=0;attempt<30;attempt++) {
            view=await read(i);
            if(view.me.position===destination) break;
            await delay(100);
          }
          assert.equal(view.me.position,destination);
          usedMobileMove=true;
        } else view=await act(i,'move',{to:destination});
      }
    }
    if (view.me.actions.includes(startGenerator)) {
      if (v2 && i === 1 && !usedGeneratorButton) {
        await mobile.bringToFront();
        await mobile.getByRole('button', { name: 'Operate generator', exact: true }).tap();
        await mobile.getByText('On generator duty · 0/6 progress', { exact: true }).waitFor();
        const joined = await read(i);
        assert.equal(joined.me.generator.progress, 0);
        assert.equal(joined.me.generator.working, true);
        await mobile.screenshot({ path: `${output}/mobile-generator-start.png`, scale:'css', timeout:90_000 });
        usedGeneratorButton = true;
      } else await act(i, 'room', { option: startGenerator });
    }
    await act(i,'end');
  }
  assert.equal((await read(hero)).me.status,'escaped');
  assert.equal(usedMobileMove, true);
  if (v2) assert.equal(usedGeneratorButton, true);
  await mobile.reload();
  await mobile.getByRole('heading', { name:'Lockdown', exact:true }).waitFor();
  assert.equal((await read(1)).me.id, playerIds[1]);
  await act(0,'finishPlaytest');
  await desktop.getByRole('heading', { name:'Lockdown ended' }).waitFor();
  assert.deepEqual((await read(1)).result,{ escaped:1,dead:0 });
  await mobile.close();
  await desktop.bringToFront();
  await desktop.screenshot({ path: `${output}/lockdown-escape-result.png`, scale:'css', timeout:90_000 });
  assert.deepEqual(errors,[]);
});

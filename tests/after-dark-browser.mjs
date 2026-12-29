import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, devices } from 'playwright';

const base = process.env.KAU_BASE_URL ?? 'http://127.0.0.1:3000';
const route = base + '/realtime/';
const evidence = process.env.KAU_AFTER_DARK_EVIDENCE;
const screenshot = async (page, name) => {
  if (evidence) {
    await mkdir(evidence, {recursive:true});
    await page.screenshot({path:evidence+'/'+name+'.jpg',quality:92,animations:'allow'});
  }
};
const ready = async page => {
  await page.waitForSelector('#archive-frames .archive-media');
  await page.waitForFunction(() => !document.querySelector('#connection').textContent.includes('Connecting'));
};
const nav = (page, name) => page.getByRole('navigation', {name:'Main menu'}).getByRole('button', {name,exact:true});
const inLobby = page => page.waitForSelector('#seated:not([hidden]) #current-code:not(:empty)');
async function access(page, name) {
  await nav(page,name).click();
  const signin = page.getByRole('button',{name:'Enter local playtest'});
  if (await signin.isVisible()) await signin.click();
}

async function loadout(page,id) {
  await access(page,'CREATE LOBBY');
  await page.getByRole('button',{name:'Edit loadouts'}).click();
  await page.locator('#ad-cast').getByRole('button',{name:id,exact:true}).click();
  for(const role of ['SURVIVØR','KILLER']){
    await page.getByRole('button',{name:role,exact:true}).click();
    const editor=page.locator('.ad-loadout');
    assert.equal(await editor.getByLabel('SKIN').inputValue(),'standard');
    assert.equal(await editor.getByLabel('MINØR').isDisabled(),true);
    assert.equal(await editor.getByLabel('MAJØR').isDisabled(),true);
    await editor.getByRole('button',{name:'SAVE',exact:true}).click();
    await editor.getByRole('status').getByText('Loadout saved.').waitFor();
    const equip=editor.getByRole('button',{name:'EQUIP',exact:true});
    if(await equip.isVisible())await equip.click();
    await editor.getByRole('button',{name:'EQUIPPED',exact:true}).waitFor();
  }
  await page.getByRole('button',{name:'The Degen List',exact:true}).click();
  await page.getByRole('button',{name:'Home',exact:true}).click();
}

test('AFTER DARK presents the intro, archive, canonical roster, and persistent settings', {timeout:40000}, async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_BIN ?? '/usr/bin/chromium',args:['--no-sandbox']});
  try {
    const context = await browser.newContext({viewport:{width:1440,height:900}});
    await context.addInitScript(() => { Math.random = () => .12; });
    const page = await context.newPage();
    const errors = [], requests = [];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',request=>requests.push(request.url()));
    const began = Date.now();
    await page.goto(route);
    await ready(page);
    const readyMs = Date.now() - began;
    if(evidence){await wait(1150);await screenshot(page,'00-desktop-intro');}
    await page.getByRole('button',{name:'Skip intro'}).click();
    assert.equal(await page.locator('[data-intro]').count(),0);
    await page.waitForTimeout(950);
    await screenshot(page,'01-desktop-home');
    assert.deepEqual(await page.locator('#ad-home button').allTextContents(),['CREATE LOBBY ↗','JOIN LOBBY ↗','THE DEGEN LIST ↗','Behind the Degens ↗','SETTINGS ↗']);
    assert.equal(await page.locator('#world canvas').count(),0);
    assert.ok(!requests.some(url=>/render-.*\.js|\.glb$/.test(url)));
    const arts = requests.filter(url=>url.includes('/assets/behind-the-degens/'));
    assert.ok(arts.length > 0 && arts.length <= 3, 'home should only request active and upcoming art');
    assert.equal(await page.locator('#archive-frames video').evaluate(video=>video.muted), true);
    await nav(page,'THE DEGEN LIST').click();
    assert.equal(await page.locator('#ad-cast .cast-entry').count(),13);
    await page.waitForTimeout(350);
    await screenshot(page,'02-desktop-roster');
    await page.getByRole('button',{name:'FIRESTARTER'}).click();
    await page.waitForSelector('.cast-art img');
    await page.waitForFunction(() => document.querySelector('.cast-art img').naturalWidth > 0);
    await page.waitForTimeout(1100);
    await screenshot(page,'03-desktop-profile');
    const first = await page.locator('.cast-art img').getAttribute('src');
    await page.getByRole('button',{name:'KILLER',exact:true}).click();
    await page.waitForFunction(() => document.querySelector('.cast-art img').naturalWidth > 0);
    assert.notEqual(await page.locator('.cast-art img').getAttribute('src'),first);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#ad-roster:not([hidden])');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#ad-home:not([hidden])');
    assert.equal(await page.locator('[data-intro]').count(),0);
    await nav(page,'Behind the Degens').click();
    assert.equal(await page.locator('#ad-reels button').count(),17);
    assert.equal(await page.locator('#archive-frames video').count(),0);
    await page.getByRole('button',{name:'PRISMITE',exact:true}).click();
    const reel = page.getByRole('dialog',{name:'PRISMITE'});
    await reel.waitFor();
    const video = reel.locator('video');
    await video.evaluate(el=>el.play());
    assert.ok((await video.getAttribute('src')).endsWith('/prismite.mp4'));
    await page.keyboard.press('Escape');
    await reel.waitFor({state:'hidden'});
    await page.waitForFunction(()=>!document.querySelector('#ad-reel-player video').hasAttribute('src'));
    assert.equal(await page.locator('#ad-gallery').isVisible(),true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#ad-home:not([hidden])');
    await nav(page,'SETTINGS').click();
    await page.getByLabel('Cinematic quality').selectOption('light');
    await page.getByLabel('Reduced motion').check();
    await page.getByRole('navigation',{name:'Settings sections'}).getByRole('button',{name:'Audio'}).click();
    await page.getByLabel('Mute all audio').check();
    await page.getByRole('button',{name:'Load Files',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Prepare game files'}).isVisible(),true);
    assert.equal(await page.locator('#ad-home #prepare-files').count(),0);
    if (process.env.KAU_TEST_CACHE === '1') {
      await page.getByRole('button',{name:'Prepare game files'}).click();
      await page.waitForFunction(() => document.querySelector('#prepare-status').textContent.includes('Game files verified'),undefined,{timeout:30000});
    }
    await page.reload();
    await ready(page);
    assert.equal(await page.locator('[data-intro]').count(),0);
    await nav(page,'SETTINGS').click();
    assert.equal(await page.getByLabel('Cinematic quality').inputValue(),'light');
    assert.equal(await page.getByLabel('Reduced motion').isChecked(),true);
    await screenshot(page,'04-desktop-settings');
    assert.deepEqual(errors,[]);
    console.log('Desktop setup',JSON.stringify({readyMs,initialArchiveRequests:arts.length,initialRendererRequests:0}));
  } finally {
    await browser.close();
  }
});

test('desktop and touch clients share a real lobby, handle join errors, and enter gameplay', {timeout:90000}, async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_BIN ?? '/usr/bin/chromium',
    args:['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try {
    const desktop = await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce'});
    const touch = await browser.newContext({...devices['iPhone 13'],defaultBrowserType:'chromium',reducedMotion:'reduce'});
    await touch.addInitScript(() => { Math.random = () => .37; });
    const page = await desktop.newPage(), phone = await touch.newPage();
    const errors = [];
    for(const client of [page,phone]) client.on('pageerror',e=>errors.push(e.message));
    await page.goto(route+'?dev=1');
    await phone.goto(route+'?dev=1');
    await ready(page); await ready(phone);
    assert.equal(await phone.locator('[data-intro]').count(),0);
    assert.equal(await phone.locator('#world canvas').count(),0);
    await phone.waitForTimeout(400);
    await screenshot(phone,'05-mobile-home');
    await nav(phone,'THE DEGEN LIST').tap();
    await phone.waitForTimeout(400);
    await screenshot(phone,'06-mobile-roster');
    await phone.getByRole('button',{name:'Home',exact:true}).tap();
    await loadout(page,'FIRESTARTER');
    await loadout(phone,'HELLBUNNY');
    await page.reload();
    await ready(page);
    await access(page,'CREATE LOBBY');
    await page.locator('#equipped-summary').getByText(/SURVIVØR · FIRESTARTER.*KILLER · FIRESTARTER/).waitFor();
    await page.locator('#create').click();
    await inLobby(page);
    const code = await page.locator('#current-code').textContent();
    await access(phone,'JOIN LOBBY');
    await phone.locator('#code').fill('000000');
    await phone.locator('#join-form button').tap();
    await phone.locator('#lobby-message').getByText('Enter a six-character lobby code.').waitFor();
    await phone.locator('#code').fill(code === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA');
    await phone.locator('#join-form button').tap();
    await phone.locator('#lobby-message').getByText('Lobby code unavailable.').waitFor();
    await phone.locator('#code').fill(code);
    await phone.locator('#join-form button').tap();
    await inLobby(phone);
    assert.equal(await phone.locator('#current-code').textContent(),code);
    const delayRoster = async route => {await wait(700);await route.continue();};
    await phone.route('**/api/roster',delayRoster);
    await phone.reload();
    await inLobby(phone);
    assert.equal(await phone.locator('#hq-picker').count(),0);
    await phone.unroute('**/api/roster',delayRoster);
    assert.equal(await phone.locator('#current-code').textContent(),code);
    await page.waitForFunction(() => window.realtime?.state.occupied === 2);
    await screenshot(page,'07-desktop-lobby');
    await phone.setViewportSize({width:844,height:390});
    await screenshot(phone,'08-mobile-landscape-lobby');
    await page.locator('#ready').click();
    await phone.locator('#ready').tap();
    await page.locator('#fill-bots').click();
    await page.locator('#start:not(:disabled)').click();
    await page.waitForSelector('#game:not([hidden]) #hud',{timeout:20000});
    await phone.waitForSelector('#joystick',{timeout:20000});
    await page.waitForFunction(() => document.querySelector('#world canvas'));
    await phone.waitForFunction(() => document.querySelector('#world canvas'));
    await phone.waitForFunction(() => window.realtime?.report().audio.menuLoops === 0);
    assert.equal(await page.locator('#archive-frames video, #archive-frames img').count(),0);
    assert.equal(await phone.locator('#archive-frames video, #archive-frames img').count(),0);
    assert.ok(await page.locator('#rig-status').isVisible());
    await page.keyboard.press('f');
    await page.waitForFunction(() => window.realtime.state.me.flash);
    await screenshot(page,'09-desktop-blackout');
    assert.equal(await page.locator('#hud-loadout button').count(),5);
    await page.locator('#hud-loadout button').nth(1).hover();
    await screenshot(page,'10-desktop-combat-hud');
    await page.keyboard.press('F3');
    await page.waitForFunction(() => window.realtime.stats.calls>0);
    const baseline=await page.evaluate(()=>window.realtime.state.me);
    for(const [index,key] of ['w','a','s','d'].entries()){
      await page.keyboard.down(key);
      await page.waitForTimeout(280);
      await page.keyboard.up(key);
      const moved=await page.evaluate(()=>window.realtime.state.me);
      if(Math.hypot(moved.x-baseline.x,moved.z-baseline.z)>.1)break;
      assert.ok(index<3,'At least one WASD direction must move the player');
    }
    const report=await page.evaluate(()=>{
      const {frame,networkMs,graphics}=window.realtime.report();
      return {fps:frame.fps,width:frame.width,height:frame.height,draws:frame.calls,triangles:frame.triangles,
        frameTime:frame.frameTime,gpu:frame.gpu,networkMs,preset:graphics.preset};
    });
    console.log('SwiftShader browser smoke sample',JSON.stringify(report));
    await phone.locator('#hud-loadout button').nth(3).tap();
    await phone.waitForFunction(() => window.realtime.state.me.flash);
    const original=await phone.evaluate(()=>window.realtime.state.me);
    const stick=await phone.locator('#joystick').boundingBox();
    const touchSession=await touch.newCDPSession(phone);
    for(const [angle,index] of [[0,0],[Math.PI/2,1],[Math.PI,2],[1.5*Math.PI,3]]){
      const position={x:stick.x+stick.width/2,y:stick.y+stick.height/2,id:1};
      await touchSession.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[position]});
      await touchSession.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{
        ...position,x:position.x+Math.cos(angle)*28,y:position.y+Math.sin(angle)*28,
      }]});
      await phone.waitForTimeout(260);
      const moved=await phone.evaluate(()=>window.realtime.state.me);
      await touchSession.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      if(Math.hypot(moved.x-original.x,moved.z-original.z)>.1)break;
      assert.ok(index<3,'At least one joystick direction must move the player');
    }
    assert.deepEqual(await phone.evaluate(()=>[scrollX,scrollY]),[0,0]);
    await screenshot(phone,'11-mobile-blackout');
    assert.equal(await phone.locator('#hud-loadout button').count(),5);
    await screenshot(phone,'12-mobile-combat-hud');
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, devices, webkit } from 'playwright';

const base = process.env.KAU_BASE_URL ?? 'http://127.0.0.1:18787';
const useWebKit = process.env.KAU_BROWSER_ENGINE === 'webkit';
const engine = useWebKit ? webkit : chromium;

test('a portrait-phone match loads, fits its HUD and toggles the flashlight once per tap', {timeout:90000}, async () => {
  const browser = await engine.launch(useWebKit ? {} : {
    executablePath:process.env.CHROMIUM_BIN ?? '/usr/bin/chromium',
    args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
  });
  let releaseRig;
  const pendingRig = new Promise(resolve => {releaseRig=resolve;});
  try {
    const phone = await browser.newContext({...devices['iPhone 13'],
      defaultBrowserType:useWebKit?'webkit':'chromium',reducedMotion:'reduce'});
    const login = await phone.request.post(base+'/api/auth/local',{headers:{Origin:base},data:{}});
    assert.equal(login.status(),204,'run this test against the local Worker with LOCAL_PLAY enabled');
    const page = await phone.newPage();
    const errors=[];
    let flashlightCommands=0;
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>{
      if(request.method()==='POST'&&request.url().endsWith('/realtime/api/sync')&&
         request.postDataJSON()?.command?.act==='flash')flashlightCommands++;
    });
    await page.route('**/assets/rig-preview-lod2.glb',async route=>{
      await pendingRig;
      await route.continue();
    });
    await page.goto(base+'/realtime/?dev=1');
    await page.getByRole('navigation',{name:'Main menu'}).getByRole('button',{name:'CREATE LOBBY'}).tap();
    await page.locator('#create:not(:disabled)').tap();
    await page.locator('#roster button').filter({hasText:'HELLBUNNY'}).tap();
    await page.locator('#ready').tap();
    await page.locator('#fill-bots').tap();
    await page.locator('#start:not(:disabled)').tap();

    const graphics = page.locator('#graphics-message');
    await graphics.getByRole('status').getByText('Loading the 3D scene…').waitFor();
    releaseRig();
    await page.waitForFunction(()=>window.realtime?.stats.calls>0);
    await graphics.waitFor({state:'hidden'});
    assert.equal(await page.locator('#character').textContent(),'HELLBUNNY');

    const layout=await page.evaluate(()=>{
      const bounds=selector=>document.querySelector(selector).getBoundingClientRect();
      return {width:innerWidth,lastSlot:bounds('#inventory button:last-child').right,
        inventoryStart:bounds('#inventory').left,rigRight:bounds('#rig-status').right,
        roleRight:bounds('#floor').right,timerLeft:bounds('#phase').left};
    });
    assert.ok(layout.lastSlot<=layout.width,'the fourth slot must fit the portrait viewport');
    assert.ok(layout.rigRight<=layout.inventoryStart,'the development label must stay within the identity card');
    assert.ok(layout.roleRight<=layout.timerLeft,'the player role must not overlap the match timer');

    const flashlight=page.locator('#touch-actions [data-act="flash"]');
    const initial=await page.evaluate(()=>window.realtime.state.me.flash);
    await flashlight.tap();
    await page.waitForFunction(initial=>window.realtime.state.me.flash!==initial,initial);
    await page.waitForFunction(()=>window.realtime.stats.flashlights>=1);
    await page.waitForTimeout(800);
    assert.equal(flashlightCommands,1);
    assert.equal(await flashlight.getAttribute('aria-pressed'),'true');

    if(process.env.KAU_PHONE_EVIDENCE)await page.screenshot({path:process.env.KAU_PHONE_EVIDENCE});
    await flashlight.tap();
    await page.waitForFunction(initial=>window.realtime.state.me.flash===initial,initial);
    await page.waitForTimeout(400);
    assert.equal(flashlightCommands,2);
    assert.equal(await flashlight.getAttribute('aria-pressed'),'false');
    assert.deepEqual(errors,[]);
  } finally {
    releaseRig();
    await browser.close();
  }
});

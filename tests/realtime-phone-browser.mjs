import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium, devices } from 'playwright';

const base = process.env.KAU_BASE_URL ?? 'http://127.0.0.1:8787';
const endpoint = name => base + '/realtime/api/' + name;
const options = {
  executablePath: process.env.CHROMIUM_BIN ?? '/usr/bin/chromium',
  args: ['--no-sandbox','--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
};
const state = page => page.evaluate(() => window.realtime.state);
const slots = page => page.locator('#hud-loadout button');
const yaw = page => page.evaluate(() => window.realtime.cameraYaw);

async function lobby(context, desired, kit) {
  const origin={Origin:base};
  const signIn=await context.request.post(base+'/api/auth/local',{headers:origin});
  assert.equal(signIn.status(),204);
  let revision=(await (await context.request.get(endpoint('loadouts'))).json()).revision;
  for(const role of ['survivor','killer']){
    const response=await context.request.post(endpoint('loadouts'),{headers:origin,data:{action:'equip',role,character:kit,revision}});
    assert.equal(response.status(),200,await response.text());
    revision=(await response.json()).revision;
  }
  for(let attempt=0;attempt<30;attempt++){
    const res=await context.request.post(endpoint('create'),{headers:origin,data:{}});
    assert.equal(res.status(),201,await res.text());
    const room=await res.json();
    const headers={...origin,Authorization:'Bearer '+room.token};
    if(room.state.lobbyRole===desired)return room;
    await context.request.post(endpoint('leave'),{headers,data:{}});
  }
  assert.fail('Could not draw '+desired+' for browser verification.');
}

async function enter(context, room) {
  await context.addInitScript(token=>{
    sessionStorage.setItem('lockdown-realtime-seat-v1',token);
    localStorage.setItem('lockdown-realtime-display-v1',JSON.stringify({quality:'low',cinema:{motion:false}}));
  },room.token);
  const page=await context.newPage(),errors=[],casts=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{
    if(req.method()==='POST'&&req.url().endsWith('/realtime/api/sync')){
      const command=req.postDataJSON()?.command;
      if(command)casts.push(command);
    }
  });
  await page.goto(base+'/realtime/?dev=1');
  await page.locator('#ready:not(:disabled)').click();
  await page.locator('#fill-bots').click();
  await page.locator('#start:not(:disabled)').click();
  await page.waitForFunction(()=>window.realtime?.stats.calls>0,{},{timeout:35000});
  await page.locator('#hud').waitFor();
  return {page,errors,casts};
}

test('desktop Killer uses mouse orbit, HUD aim and a single authoritative quick-cast', {timeout:90000}, async()=>{
  const browser=await chromium.launch(options);
  try{
    const context=await browser.newContext({viewport:{width:1160,height:760},reducedMotion:'reduce'});
    const room=await lobby(context,'Killer','firestarter');
    const {page,errors,casts}=await enter(context,room);
    const labels=page.locator('.hud-slot-label');
    assert.deepEqual(await labels.allTextContents(),['ITEM','SKILL 1','KILLER ATTACK','FLASHLIGHT','PASSIVE']);
    assert.equal(await page.locator('[aria-label^="Rotate"]').count(),0);
    assert.equal(await page.locator('#character').textContent(),'FIRESTARTER');
    assert.match(await page.locator('#life').textContent(),/^2\/2 HP/);
    const initial=await yaw(page);
    await page.mouse.click(580,300);
    assert.ok(Math.abs(await yaw(page)-initial)<.01);
    await page.mouse.move(580,300);
    await page.mouse.down({button:'right'});
    await page.mouse.move(660,300,{steps:6});
    await page.mouse.up({button:'right'});
    await page.waitForFunction(old=>Math.abs(window.realtime.cameraYaw-old)>.20,initial);
    await page.waitForTimeout(450);
    const rightOrbit=await yaw(page);
    await page.keyboard.press('Escape');
    await page.getByLabel('Camera drag').selectOption('1');
    await page.locator('#close-panel').click();
    await page.mouse.move(660,300);
    await page.mouse.down({button:'middle'});
    await page.mouse.move(585,300,{steps:6});
    await page.mouse.up({button:'middle'});
    await page.waitForFunction(old=>Math.abs(window.realtime.cameraYaw-old)>.16,rightOrbit);
    await page.waitForTimeout(450);
    const orbit=await yaw(page);
    await page.mouse.move(690,310);
    await slots(page).nth(2).hover();
    assert.match(await page.locator('.hud-slot').nth(2).locator('.hud-tooltip').textContent(),/CATCH THESE FLAMES/);
    await slots(page).nth(2).click();
    await page.waitForFunction(()=>window.realtime.state.me.cooldowns.attack>window.realtime.state.now);
    assert.ok(await page.locator('.hud-slot').nth(2).evaluate(el=>el.classList.contains('cooling')));
    assert.equal(casts.filter(command=>command.act==='attack').length,1);
    assert.ok(Number.isFinite(casts.find(command=>command.act==='attack').yaw));
    assert.ok(Math.abs(await yaw(page)-orbit)<.05,'HUD pointer interactions do not orbit');
    assert.equal(await page.locator('#panel').isHidden(),true);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

test('phone Survivor moves, orbits and casts with separate touches and long-press shows information only', {timeout:90000}, async()=>{
  const browser=await chromium.launch(options);
  try{
    const context=await browser.newContext({...devices['iPhone 13'],defaultBrowserType:'chromium',reducedMotion:'reduce'});
    const room=await lobby(context,'Survivor','hellbunny');
    const {page,errors,casts}=await enter(context,room);
    assert.deepEqual(await page.locator('.hud-slot-label').allTextContents(),['ITEM','SKILL 1','SKILL 2','FLASHLIGHT','PASSIVE']);
    assert.ok(await slots(page).last().isVisible());
    const position=await slots(page).last().boundingBox();
    assert.ok(position.x+position.width<=390);
    const controls=await page.evaluate(()=>{
      const bounds=selector=>document.querySelector(selector).getBoundingClientRect();
      return {joystick:bounds('#joystick').toJSON(),touch:bounds('#touch-actions').toJSON(),
        header:bounds('#match-header').toJSON(),identity:bounds('#hud .identity').toJSON()};
    });
    for(const area of [controls.joystick,controls.touch]){
      assert.ok(area.top>controls.header.bottom,'touch controls clear the timer and header');
      assert.ok(area.bottom<controls.identity.top,'touch controls clear the portrait and action bar');
    }

    const touch=await context.newCDPSession(page);
    const screen=(type,touchPoints)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints});
    const center=(bounds,id)=>({x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2,id});
    const light=center(await slots(page).nth(3).boundingBox(),3);
    await screen('touchStart',[light]);
    await page.waitForTimeout(650);
    await screen('touchEnd',[]);
    await page.waitForTimeout(250);
    assert.equal(casts.filter(command=>command.act==='flash').length,0);
    assert.ok(await page.locator('.hud-slot').nth(3).evaluate(el=>el.hasAttribute('data-tooltip')));
    const stick=center(await page.locator('#joystick').boundingBox(),1);
    const before=await state(page), initial=await yaw(page);
    let movedWhileOrbiting=false;
    for(const [dx,dy] of [[24,0],[0,-24],[-24,0],[0,24]]){
      const world={x:170,y:365,id:2};
      await screen('touchStart',[stick]);
      await screen('touchStart',[stick,world]);
      const moved={...stick,x:stick.x+dx,y:stick.y+dy};
      await screen('touchMove',[moved,{...world,x:world.x+44}]);
      try{
        await page.waitForFunction(start=>{
          const me=window.realtime.state.me;
          return Math.hypot(me.x-start.x,me.z-start.z)>.04;
        },before.me,{polling:100,timeout:1600});
        movedWhileOrbiting=true;
      }catch(error){
        if(error.name!=='TimeoutError')throw error;
      }
      if(movedWhileOrbiting){
        await Promise.all([screen('touchStart',[moved,{...world,x:world.x+44},light]),screen('touchEnd',[])]);
        break;
      }
      await screen('touchEnd',[]);
    }
    assert.ok(movedWhileOrbiting,'the server observes movement with the camera touch still down');
    await page.waitForFunction(old=>Math.abs(window.realtime.cameraYaw-old)>.10,initial);
    await page.waitForFunction(()=>window.realtime.state.me.flash,null,{timeout:8000});
    assert.equal(casts.filter(command=>command.act==='flash').length,1);
    await slots(page).nth(1).tap();
    await page.waitForFunction(()=>window.realtime.state.me.kit.find(x=>x.id==='problemChild').active);
    assert.equal(casts.filter(command=>command.id==='problemChild').length,1);
    assert.equal(await page.locator('#panel').isHidden(),true);
    assert.deepEqual(await page.evaluate(()=>[scrollX,scrollY]),[0,0]);
    if(process.env.KAU_PHONE_EVIDENCE)await page.screenshot({path:process.env.KAU_PHONE_EVIDENCE});
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
});

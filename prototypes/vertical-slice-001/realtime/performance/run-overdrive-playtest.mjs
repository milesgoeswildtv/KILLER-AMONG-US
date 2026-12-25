import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, devices, webkit } from 'playwright-core';
import { makeServer } from '../server/http.js';

const build=resolve(process.argv[2]??'dist-realtime');
const output=resolve(process.argv[3]??'/tmp/overdrive-playtest');
await mkdir(output,{recursive:true});
const server=makeServer({desktopRoot:build});
await new Promise((ready,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ready));
const url=`http://127.0.0.1:${server.address().port}/realtime/`;
const report={connectedSeats:0,sessions:[]};
const later={timeout:90000};
const artStudio=process.env.KAU_ART_STUDIO==='1';
let heartbeat,browser;

async function send(action,body,token){
  const reply=await fetch(url+'api/'+action,{method:'POST',headers:{
    'Content-Type':'application/json',...(token&&{Authorization:'Bearer '+token}),
  },body:JSON.stringify(body)});
  assert.ok(reply.ok,await reply.clone().text());
  const data=await reply.json();
  assert.equal(data.notice,undefined);
  return data;
}

try{
  const host=await send('create',{});
  const seats=[host,...await Promise.all(Array.from({length:5},()=>send('join',{code:host.state.code})))];
  const pick=['hellbunny','raven','queenpin','remnant','firestarter','disruptor'];
  const sync=(seat,command)=>send('sync',{matchId:host.state.matchId,command},seat.token);
  await Promise.all(seats.map((seat,i)=>sync(seat,{act:'choose',character:pick[i]})));
  await Promise.all(seats.map(seat=>sync(seat,{act:'ready',ready:true})));
  const start=(await sync(host,{act:'start'})).state;
  assert.equal(start.phase,'loading');
  assert.equal(start.killer,undefined);
  host.state=start;
  await wait(3400);
  for(const seat of seats)seat.state=(await sync(seat)).state;
  assert.ok(seats.every(seat=>seat.state.phase==='active'&&seat.state.me.inventory));
  report.connectedSeats=seats.length;
  heartbeat=setInterval(()=>{for(const seat of seats)void sync(seat).catch(()=>{});},2500);
  const killer=seats.find(seat=>seat.state.me.role==='Killer');
  const survivors=seats.filter(seat=>seat.state.me.role==='Survivor');
  const primary=artStudio?survivors.find(seat=>['hellbunny','queenpin'].includes(seat.state.me.character)):survivors[0];
  const clients=[killer,primary];
  for(const [index,seat] of clients.entries()){
    const mobile=index===1,mobileWebKit=mobile&&process.env.OVERDRIVE_WEBKIT==='1';
    browser=mobileWebKit?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM??'/usr/bin/chromium',
      args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    const page=await browser.newPage({
      ...(mobile?{...devices['iPhone 13'],reducedMotion:'reduce'}:
        {viewport:{width:960,height:620},deviceScaleFactor:1,reducedMotion:'reduce'}),
      ...(artStudio?{recordVideo:{dir:output,size:mobile?{width:390,height:664}:{width:960,height:620}}}:{}),
    });
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',entry=>{if(entry.type()==='error'&&/WebGLProgram|VALIDATE_STATUS|GL_INVALID/.test(entry.text()))errors.push(entry.text());});
    await page.addInitScript(token=>{
      sessionStorage.setItem('lockdown-realtime-seat-v1',token);
      localStorage.setItem('lockdown-realtime-display-v1',JSON.stringify({quality:'low'}));
    },seat.token);
    const started=Date.now();
    await page.goto(url+'?dev=1',{timeout:90000});
    const {character,role}=seat.state.me;
    const folder=artStudio&&['queenpin','hellbunny'].includes(character)?'graphics4':'roster-rigs';
    const expected=`${folder}/${character}-${role.toLowerCase()}-mobile.glb`;
    await page.waitForFunction(model=>window.realtime?.state?.phase==='active'&&window.realtime.stats.modelFile===model,expected,later);
    const readyMs=Date.now()-started;
    if(mobile)await page.locator('#touch-actions [data-act="flash"]').tap({timeout:45000});
    else await page.keyboard.press('f');
    await page.waitForFunction(()=>window.realtime?.state?.me.flash&&window.realtime.stats.flashlights>0,null,later);
    const location=()=>page.evaluate(()=>({x:realtime.state.me.x,z:realtime.state.me.z}));
    const origin=await location();
    let moved=false;
    for(const key of mobile?['right','up','left']:['w','d','s']){
      if(mobile){
        const bounds=await page.locator('#joystick').boundingBox();
        assert.ok(bounds,'The mobile joystick is visible');
        const x=bounds.x+bounds.width*.5,y=bounds.y+bounds.height*.5;
        await page.mouse.move(x,y);
        await page.mouse.down();
        await page.mouse.move(x+(key==='right'?30:key==='left'?-30:0),y-(key==='up'?30:0));
        await wait(950);
        await page.mouse.up();
      }else{
        await page.keyboard.down(key);
        await wait(950);
        await page.keyboard.up(key);
      }
      await wait(650);
      const current=await location();
      moved=Math.hypot(current.x-origin.x,current.z-origin.z)>.15;
      if(moved)break;
    }
    assert.ok(moved,'The shared client input moved the player on the server');
    if(mobile){
      await page.locator('[data-act="settings"]:visible').first().tap({timeout:45000});
      await page.getByLabel('Gameplay graphics').selectOption('custom');
      await page.locator('label').filter({hasText:/^Render scale/}).locator('select').selectOption('0.6');
      await page.locator('#close-panel').tap({timeout:45000});
      await page.waitForFunction(()=>realtime.stats.quality==='custom'&&Math.abs(realtime.stats.dpr-.6)<.01,null,later);
    }
    const stats=await page.evaluate(()=>({draws:realtime.stats.calls,shadowPasses:realtime.stats.shadowPasses,
      floor:realtime.state.me.floor,local:realtime.state.me.role,scroll:[scrollX,scrollY],scale:realtime.stats.dpr}));
    assert.equal(stats.shadowPasses,0);
    assert.deepEqual(stats.scroll,[0,0]);
    if(!mobile){
      await page.keyboard.press('v');
      await page.waitForFunction(()=>realtime.state.me.attack||realtime.state.me.cooldowns.attack>realtime.state.now,null,later);
    }
    const image=mobile?'gameplay-mobile.png':'gameplay-killer.png';
    if(artStudio&&!mobile){
      await page.keyboard.down('d');
      await wait(1900);
      await page.keyboard.up('d');
      await wait(950);
    }
    await page.screenshot({path:resolve(output,image),timeout:90000});
    assert.deepEqual(errors,[]);
    report.sessions.push({browser:mobileWebKit?'WebKit':'Chromium',viewport:page.viewportSize(),mobile,rig:expected,readyMs,
      movement:mobile?'joystick pointer drag':'keyboard',liveResize:mobile,stats,image});
    console.log(JSON.stringify(report.sessions.at(-1)));
    await browser.close();browser=null;
  }
  await writeFile(resolve(output,'playtest.json'),JSON.stringify(report,null,2));
}finally{
  clearInterval(heartbeat);
  await browser?.close();
  await new Promise(done=>server.close(done));
}

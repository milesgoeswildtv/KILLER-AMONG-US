import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { ROSTER } from '../server/match.js';

const origin=process.env.REALTIME_URL||'http://127.0.0.1:3001';
const out=process.env.REALTIME_EVIDENCE||'/tmp/lockdown-v04-browser';
const api=origin+'/realtime/api/';
const url=origin+'/realtime/?dev=1';
const errors=[];
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']});
const desktop=await browser.newPage({viewport:{width:1152,height:648},deviceScaleFactor:1});
const mobile=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:1,isMobile:true,hasTouch:true});
for(const page of [desktop,mobile]){
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')console.log('Browser error:',m.text())});
}
const client=(path,payload,token)=>fetch(api+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
  body:JSON.stringify(payload)}).then(r=>r.json());
const state=page=>page.evaluate(()=>window.realtime?.state);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const shot=(page,name)=>page.screenshot({path:join(out,name+'.jpg'),quality:92,timeout:22000});
const metrics=async page=>page.evaluate(async ()=>{
  const stats=[],frames=[];
  let last=performance.now();
  for(let i=0;i<90;i++)await new Promise(resolve=>requestAnimationFrame(t=>{
    if(t>last)frames.push(t-last);
    last=t;stats.push(realtime.stats);resolve();
  }));
  frames.sort((a,b)=>a-b);
  const mean=frames.reduce((a,b)=>a+b,0)/frames.length;
  return {renderer:navigator.userAgent,samples:frames.length,mean,p95:frames[Math.floor(frames.length*.95)],worst:frames.at(-1),
    fps:1000/mean,render:stats.at(-1),heap:performance.memory?.usedJSHeapSize};
});
let interval;
try{
  await Promise.all([desktop.goto(url),mobile.goto(url)]);
  await desktop.locator('#ad-home [data-screen-target=create]').click();
  await desktop.locator('#create').click();
  await desktop.waitForFunction(()=>window.realtime?.state?.code);
  const {code}=await state(desktop);
  await mobile.locator('#ad-home [data-screen-target=join]').click();
  await mobile.locator('#code').fill(code);
  await mobile.locator('#join-form button').click();
  await mobile.waitForFunction(()=>window.realtime?.state?.code);
  const guests=await Promise.all(Array.from({length:4},()=>client('join',{code})));
  assert.ok(guests.every(c=>c.token));
  for(const [i,c] of guests.entries()){
    const send=command=>client('sync',{matchId:c.state.matchId,command},c.token);
    assert.ok(!(await send({act:'choose',character:ROSTER[i+2].id})).notice);
    assert.ok(!(await send({act:'ready',ready:true})).notice);
  }
  interval=setInterval(()=>{for(const c of guests)void client('sync',{matchId:c.state.matchId},c.token).then(r=>{if(r.state)c.state=r.state;});},900);
  await desktop.locator('#roster button').nth(0).click();
  await mobile.locator('#roster button').nth(1).click();
  await desktop.locator('#ready').click();
  await mobile.locator('#ready').click();
  await shot(desktop,'01-lobby');
  await desktop.locator('#start').click();
  await Promise.all([desktop,mobile].map(p=>p.waitForFunction(()=>window.realtime?.state?.phase==='active'&&window.realtime.stats.calls>0,null,{timeout:18000})));
  const role=(await state(desktop)).me.role;
  await desktop.bringToFront();
  await shot(desktop,'02-desktop');
  const movement=await state(desktop);
  await desktop.keyboard.down('w');
  await delay(525);
  await desktop.keyboard.up('w');
  const walked=await state(desktop);
  assert.ok(Math.hypot(walked.me.x-movement.me.x,walked.me.z-movement.me.z)>.09);
  await desktop.keyboard.press('c');
  await delay(370);
  const desktopMetrics=await metrics(desktop);
  await mobile.bringToFront();
  await mobile.locator('#joystick').waitFor({state:'visible'});
  const stick=await mobile.locator('#joystick').boundingBox();
  const sprint=await mobile.locator('#touch-sprint').boundingBox();
  const rotate=await mobile.getByRole('button',{name:'Rotate right'}).boundingBox();
  const cdp=await mobile.context().newCDPSession(mobile);
  const j={x:stick.x+stick.width*.5,y:stick.y+stick.height*.5,id:1};
  const dragged={...j,x:j.x+stick.width*.7,y:j.y-stick.height*.7};
  const s={x:sprint.x+sprint.width*.5,y:sprint.y+sprint.height*.5,id:2};
  const c={x:rotate.x+rotate.width*.5,y:rotate.y+rotate.height*.5,id:3};
  const viewport=()=>mobile.evaluate(()=>[scrollX,scrollY,visualViewport.pageLeft,visualViewport.pageTop,visualViewport.scale]);
  const startingViewport=await viewport();
  await mobile.evaluate(()=>{
    window.joystickMoves=[];
    document.addEventListener('touchmove',event=>{
      if(event.target.closest('#joystick'))window.joystickMoves.push(event.defaultPrevented);
    },{passive:true});
  });
  const before=await state(mobile);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[j]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[j,s]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[j,s,c]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[dragged,s,c]});
  await delay(600);
  await shot(mobile,'03-multitouch');
  assert.deepEqual(await viewport(),startingViewport);
  assert.ok((await mobile.evaluate(()=>window.joystickMoves)).includes(true),'Joystick must cancel native touch scrolling.');
  const moved=await state(mobile);
  assert.ok(Math.hypot(moved.me.x-before.me.x,moved.me.z-before.me.z)>.12);
  assert.ok(moved.me.stamina<before.me.stamina);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  await delay(420);
  const released=await state(mobile);await delay(400);const stopped=await state(mobile);
  assert.ok(Math.hypot(stopped.me.x-released.me.x,stopped.me.z-released.me.z)<.16);
  assert.equal(await mobile.locator('#stick').evaluate(element=>element.style.transform),'');
  assert.equal(await mobile.locator('#touch-sprint').evaluate(element=>element.classList.contains('on')),false);
  const mobileMetrics=await metrics(mobile);
  await mobile.reload();
  await mobile.waitForFunction(()=>window.realtime?.state?.phase==='active');
  const reconnect=await state(mobile);
  assert.equal(reconnect.me.role,before.me.role);
  assert.equal(reconnect.me.id,before.me.id);
  assert.equal(reconnect.deadline,before.deadline);
  assert.equal(reconnect.me.hp,before.me.hp);
  assert.deepEqual(errors,[]);
  const report={clients:6,renderedClients:2,protocolClients:4,desktopRole:role,desktopMetrics,mobileMetrics,
    desktopMovement:Math.hypot(walked.me.x-movement.me.x,walked.me.z-movement.me.z),
    multitouchMovement:Math.hypot(moved.me.x-before.me.x,moved.me.z-before.me.z),reconnected:true};
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(report);
}finally{clearInterval(interval);await browser.close();}

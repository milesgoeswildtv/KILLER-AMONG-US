import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { chromium } from 'playwright-core';

const root = process.env.SLICE_URL || 'http://127.0.0.1:3000/v0.2/';
const executablePath = process.env.CHROMIUM || '/usr/bin/chromium';
const nativeGraphics=process.env.NATIVE_GRAPHICS==='1';
const softwareFlags=nativeGraphics?[]:['--use-angle=swiftshader','--enable-unsafe-swiftshader'];
const browser=await chromium.launch({
  executablePath,args:['--no-sandbox','--enable-precise-memory-info',...softwareFlags],
});
const errors=[];
async function open(options, query='') {
  const page=await browser.newPage(options);
  page.on('pageerror',err=>errors.push(err.message));
  await page.goto(root+'?dev=1'+query);
  await page.waitForFunction(()=>window.lockdown?.snapshot.metrics.calls>0, null,{timeout:30000});
  return page;
}
const snap=page=>page.evaluate(()=>lockdown.snapshot);
const wait=(page,fn,args)=>page.waitForFunction(fn,args,{timeout:30000});
const shot=(page,name)=>page.screenshot({path:`evidence/${name}.jpg`,quality:91,animations:'disabled',timeout:25000});
async function drive(page, targetX, targetZ, tolerance=.21) {
  for(let i=0;i<38;i++){
    const s=await snap(page);
    const dx=targetX-s.x, dz=targetZ-s.z;
    if(Math.hypot(dx,dz)<=tolerance)return;
    const a=dx*Math.cos(s.yaw)-dz*Math.sin(s.yaw);
    const b=-dx*Math.sin(s.yaw)-dz*Math.cos(s.yaw);
    const keys=[];
    if(Math.abs(a)>tolerance*.46)keys.push(a>0?'d':'a');
    if(Math.abs(b)>tolerance*.46)keys.push(b>0?'w':'s');
    for(const key of keys)await page.keyboard.down(key);
    await page.waitForTimeout(Math.min(250,Math.max(70,Math.hypot(dx,dz)*166)));
    for(const key of keys)await page.keyboard.up(key);
  }
  const s=await snap(page);
  if(Math.hypot(s.x-targetX,s.z-targetZ)<tolerance*1.3)return;
  throw Error(`Could not reach ${targetX}, ${targetZ} from ${s.x.toFixed(2)}, ${s.z.toFixed(2)}`);
}
async function exercise() {
  const page=await open({viewport:{width:1440,height:900}});
  await page.waitForTimeout(1100);
  await shot(page,'01-workshop-desktop');
  await page.keyboard.press('e');
  await wait(page,()=>lockdown.snapshot.crate==='open');
  assert.equal((await snap(page)).inventory[2],'Health Pack');
  await page.keyboard.press('q');
  await wait(page,()=>lockdown.snapshot.action?.lit===true);
  await shot(page,'02-lighter');
  await wait(page,()=>lockdown.snapshot.effects>2);
  await page.waitForTimeout(850);
  await shot(page,'03-burning-container');
  await drive(page,-4.43,-2.68);
  await page.keyboard.press('e');
  await wait(page,()=>lockdown.snapshot.action?.time>.6);
  await shot(page,'04-generator-repair');
  await page.keyboard.down('s');
  await wait(page,()=>lockdown.snapshot.action===null);
  await page.keyboard.up('s');
  assert.equal((await snap(page)).generator,false);
  assert.equal((await snap(page)).action,null);
  await page.keyboard.press('e');
  await wait(page,()=>lockdown.snapshot.generator);
  await drive(page,1.11,-2.65,.32);
  await page.keyboard.press('e');
  await wait(page,()=>lockdown.snapshot.lighting===1);
  await page.waitForTimeout(950);await shot(page,'05-emergency-green');
  await page.keyboard.press('e');
  await wait(page,()=>lockdown.snapshot.lighting===2);
  await page.waitForTimeout(950);await shot(page,'06-emergency-crimson');
  await page.keyboard.press('e');
  await wait(page,()=>lockdown.snapshot.lighting===3);
  await page.keyboard.press('f');
  await drive(page,-.08,-2.68,.24);
  await page.waitForTimeout(800);await shot(page,'07-flashlight-blackout');
  await page.keyboard.press('F3');
  await page.selectOption('#debug-light','0');
  await page.keyboard.press('F3');
  await drive(page,.78,-.85);
  await drive(page,1.12,-.84);
  await drive(page,3.84,-.82);
  assert.equal(await page.locator('#room').textContent(),'HQ CORRIDOR');
  await shot(page,'08-corridor-traversal');
  const startYaw=(await snap(page)).yaw;
  await page.keyboard.press('c');
  await wait(page,y=>Math.abs(lockdown.snapshot.yaw-y-Math.PI/2)<.025,startYaw);
  const before=await snap(page);
  await page.keyboard.down('w');
  await wait(page,x=>lockdown.snapshot.x<x-.09,before.x);
  await page.keyboard.up('w');
  await drive(page,4.75,-4.05,.31);
  await page.keyboard.press('e');
  await wait(page,()=>lockdown.snapshot.gate);
  await page.keyboard.press('c');
  await page.waitForTimeout(850);
  await shot(page,'09-security-gate');
  const desktop=await snap(page);
  await page.close();
  const phone=await open({viewport:{width:844,height:390},deviceScaleFactor:2,isMobile:true,hasTouch:true},'&touch=1');
  await shot(phone,'10-mobile-hud');
  const cdp=await phone.context().newCDPSession(phone);
  const joystick=await phone.locator('#joystick').boundingBox();
  const action=await phone.locator('.touch-actions [data-act="flash"]').boundingBox();
  const center=box=>({x:box.x+box.width/2,y:box.y+box.height/2});
  const stick={...center(joystick),id:1};stick.y-=joystick.width*.28;
  const flash={...center(action),id:2};
  const origin=await snap(phone);
  const send=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  await send('touchStart',[stick]);
  await phone.waitForTimeout(160);
  await send('touchStart',[stick,flash]);
  await phone.waitForTimeout(130);
  await send('touchEnd',[stick]);
  await wait(phone,position=>Math.hypot(lockdown.snapshot.x-position.x,lockdown.snapshot.z-position.z)>.18,origin);
  await send('touchEnd',[]);
  const after=await snap(phone);
  assert.ok(Math.hypot(after.x-origin.x,after.z-origin.z)>.17,'analog touch moves');
  assert.equal(after.flashlight,true,'second touch toggles flashlight during movement');
  await phone.waitForTimeout(400);
  const stop=await snap(phone);
  assert.ok(Math.hypot(stop.x-after.x,stop.z-after.z)<.13,'release stops movement');
  await phone.close();
  for(const view of ['front','rear','left','right','three_front','three_rear','pose']){
    const actor=await open({viewport:{width:1000,height:850}},`&inspect=${view}`);
    await actor.waitForTimeout(380);
    await shot(actor,'character-'+view);
    await actor.close();
  }
  assert.deepEqual(errors,[]);
  await writeFile('evidence/browser-checks.json',JSON.stringify({
    chromium:browser.version(), desktop, mobile:stop, errors,
    verified:['desktop movement','loot','lighter sequence','fire rendering','repair interruption/retry','lighting switch','flashlight','doorway traversal','90-degree rotation','gate','emulated CDP multitouch and release'],
  },null,2));
  console.log('Browser scenarios passed');
}
async function benchmark() {
  const seconds=Number(process.env.DURATION||900);
  const preset=process.env.BENCH_PRESET||'low';
  const destination=process.env.BENCH_OUTPUT||'evidence/sustained-chromium.json';
  const page=await open({viewport:{width:1920,height:1080}},'&quality='+preset);
  await page.keyboard.press('F3');
  await page.waitForTimeout(3000);
  const duration=seconds*1000, intervals=[];
  const start=performance.now();
  let mode=1;
  while(performance.now()-start<duration){
    const elapsed=performance.now()-start;
    const next=elapsed<duration/3?1:6;
    if(mode!==next){
      await page.selectOption('#debug-actors',String(next));
      await wait(page,n=>lockdown.snapshot.actors===n,next);
      mode=next;
    }
    if(intervals.length%4===0) await page.keyboard.press('f');
    if(intervals.length%5===1) await page.locator('#debug-fire').click();
    if(intervals.length%6===2) await page.keyboard.press('c');
    await page.evaluate(()=>{
      const measurements=[];
      window.measure=measurements;
      const tick=t=>{
        if(window.measure!==measurements)return;
        measurements.push(t);
        if(measurements.length<1500)requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.waitForTimeout(Math.min(15000,Math.max(1000,duration-elapsed)));
    const result=await page.evaluate(()=>{
      const values=window.measure.slice(1).map((x,i)=>x-window.measure[i]).sort((a,b)=>a-b);
      const mean=values.reduce((sum,x)=>sum+x,0)/values.length;
      return {
        frameSamples:values.length,fps:1000/mean,p95:values[Math.floor(values.length*.95)],heap:performance.memory?.usedJSHeapSize,
        ...lockdown.snapshot,
      };
    });
    intervals.push({wallSeconds:(performance.now()-start)/1000,...result});
    await writeFile(destination,JSON.stringify({
      targetSeconds:seconds, viewport:[1920,1080], preset, chromium:browser.version(), backend:nativeGraphics?'Browser default graphics path':'SwiftShader software WebGL', intervals, errors,
    },null,2));
    console.log(intervals.at(-1).wallSeconds.toFixed(0),mode,result.fps.toFixed(1),result.metrics.calls);
  }
  assert.deepEqual(errors,[]);
}
await mkdir('evidence',{recursive:true});
try {
  if(process.argv.includes('--sustained'))await benchmark();else await exercise();
} finally {
  await browser.close();
}

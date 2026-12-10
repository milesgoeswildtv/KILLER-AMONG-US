import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const root=process.env.SLICE_URL||'http://127.0.0.1:3000/v0.2/';
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM||'/usr/bin/chromium',
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
const errors=[];
try {
  const page=await browser.newPage({viewport:{width:844,height:390},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(root+'?dev=1&quality=low&touch=1');
  const wait=(fn,argument)=>page.waitForFunction(fn,argument,{timeout:30000});
  await wait(()=>window.lockdown?.snapshot.metrics.calls>0);
  const snap=()=>page.evaluate(()=>lockdown.snapshot);
  const cdp=await page.context().newCDPSession(page);
  const joystick=await page.locator('#joystick').boundingBox();
  const sprint=await page.locator('#touch-sprint').boundingBox();
  const send=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const stick={x:joystick.x+joystick.width/2,y:joystick.y+joystick.height*.14,id:1};
  const sprintPoint={x:sprint.x+sprint.width/2,y:sprint.y+sprint.height/2,id:2};
  await send('touchStart',[stick]);
  await wait(()=>Math.hypot(lockdown.snapshot.vx,lockdown.snapshot.vz)>1.8);
  await send('touchStart',[stick,sprintPoint]);
  await wait(()=>Math.hypot(lockdown.snapshot.vx,lockdown.snapshot.vz)>3.45);
  const speed=Math.hypot((await snap()).vx,(await snap()).vz);
  await send('touchCancel',[]);
  await wait(()=>Math.hypot(lockdown.snapshot.vx,lockdown.snapshot.vz)===0);
  assert.ok(speed<=4.1);
  await page.keyboard.press('F3');
  const presets=[];
  for(const value of ['low','standard','high']){
    await page.selectOption('#debug-quality',value);
    await wait(q=>lockdown.snapshot.quality===q,value);
    await page.waitForTimeout(1400);
    const state=await snap();
    presets.push({preset:value,drawingBuffer:[state.width,state.height],metrics:state.metrics});
  }
  assert.ok(presets[0].drawingBuffer[0]<presets[1].drawingBuffer[0]);
  assert.ok(presets[1].drawingBuffer[0]<presets[2].drawingBuffer[0]);
  assert.deepEqual(errors,[]);
  await writeFile('evidence/v0.2/presets-touch-check.json',JSON.stringify({presets,sprintSpeed:speed,touchCancellation:'zero velocity',browser:browser.version(),errors},null,2));
  console.log('Graphics presets and simultaneous sprint passed');
} finally {
  await browser.close();
}

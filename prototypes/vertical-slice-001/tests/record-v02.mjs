import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out=process.env.CAPTURE_DIR||'/tmp/lockdown-v02-capture';
const evidence='evidence/v0.2';
mkdirSync(evidence,{recursive:true});
mkdirSync(join(out,'frames'),{recursive:true});
const frames=[],beats=[],errors=[];
const browser=await chromium.launch({
  executablePath:'/usr/bin/chromium',ignoreDefaultArgs:['--mute-audio'],
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required'],
});
const page=await browser.newPage({viewport:{width:960,height:540},deviceScaleFactor:1});
page.on('pageerror',error=>errors.push(error.message));
await page.addInitScript(()=>{
  const original=AudioNode.prototype.connect;
  AudioNode.prototype.connect=function(destination,...args){
    const result=original.call(this,destination,...args);
    if(destination===this.context.destination&&!window.gameplayRecorder){
      const streamDestination=this.context.createMediaStreamDestination();
      original.call(this,streamDestination);
      const recorder=new MediaRecorder(streamDestination.stream,{mimeType:'audio/webm;codecs=opus'});
      const chunks=[];
      recorder.ondataavailable=e=>chunks.push(e.data);
      const recording={recorder,chunks,start:Date.now()/1000};
      window.gameplayRecorder=recording;
      recorder.start();
    }
    return result;
  };
});
const snap=()=>page.evaluate(()=>lockdown.snapshot);
const wait=(fn,arg)=>page.waitForFunction(fn,arg,{timeout:20000});
const delay=ms=>page.waitForTimeout(ms);
function beat(text){beats.push({text,t:Date.now()/1000});console.log(text);}
const shot=name=>page.screenshot({path:`${evidence}/${name}.jpg`,quality:91,timeout:15000});
async function drive(x,z,tolerance=.26){
  const held=new Set();
  try {
    for(let i=0;i<65;i++){
      const s=await snap(), dx=x-s.x, dz=z-s.z;
      if(Math.hypot(dx,dz)<tolerance)return;
      const a=dx*Math.cos(s.yaw)-dz*Math.sin(s.yaw);
      const b=-dx*Math.sin(s.yaw)-dz*Math.cos(s.yaw);
      const next=new Set();
      if(Math.abs(a)>tolerance*.36)next.add(a>0?'d':'a');
      if(Math.abs(b)>tolerance*.36)next.add(b>0?'w':'s');
      for(const key of held)if(!next.has(key)){await page.keyboard.up(key);held.delete(key);}
      for(const key of next)if(!held.has(key)){await page.keyboard.down(key);held.add(key);}
      await delay(Math.min(145,Math.max(52,Math.hypot(dx,dz)*105)));
    }
    const p=await snap();
    if(Math.hypot(x-p.x,z-p.z)>.39)throw Error(`Waypoint ${x},${z} missed at ${p.x},${p.z}`);
  } finally {
    for(const key of held)await page.keyboard.up(key);
  }
}
const cdp=await page.context().newCDPSession(page);
let capturing=false;
cdp.on('Page.screencastFrame',payload=>{
  void cdp.send('Page.screencastFrameAck',{sessionId:payload.sessionId}).catch(()=>{});
  if(!capturing)return;
  const name=String(frames.length).padStart(6,'0')+'.jpg';
  frames.push({name,t:payload.metadata.timestamp??Date.now()/1000,received:Date.now()/1000});
  writeFileSync(join(out,'frames',name),Buffer.from(payload.data,'base64'));
});
try {
  await page.goto(process.env.SLICE_URL||'http://127.0.0.1:3000/v0.2/?dev=1&quality=low');
  await wait(()=>window.lockdown?.snapshot.metrics.calls>0);
  await page.keyboard.press('1');
  await delay(750);
  await shot('workshop');
  await cdp.send('Page.startScreencast',{format:'jpeg',quality:85,maxWidth:960,maxHeight:540,everyNthFrame:1});
  capturing=true;
  beat('Workshop');
  await delay(650);
  await page.keyboard.press('e');
  await wait(()=>lockdown.snapshot.crate==='open');
  await page.keyboard.press('q');
  await wait(()=>lockdown.snapshot.effects>2);
  await delay(700);await shot('ignition');
  beat('Generator');
  await drive(-4.43,-2.68,.30);
  await page.keyboard.press('e');
  await wait(()=>lockdown.snapshot.action?.kind==='repair'&&lockdown.snapshot.action.time>.80);
  await shot('generator');
  await wait(()=>lockdown.snapshot.generator);
  beat('Lighting');
  await drive(1.11,-2.65,.32);
  for(const lighting of [1,2,3]){
    await page.keyboard.press('e');
    await wait(mode=>lockdown.snapshot.lighting===mode,lighting);
    await delay(lighting===3?390:225);
  }
  await page.keyboard.press('f');
  await page.mouse.move(460,310);
  await page.mouse.down({button:'right'});
  await page.mouse.move(248,336,{steps:5});
  await wait(()=>Number.isFinite(lockdown.snapshot.aim));
  await delay(250);await shot('blackout');
  await page.mouse.up({button:'right'});
  await page.keyboard.press('e');
  await wait(()=>lockdown.snapshot.lighting===0);
  await page.keyboard.press('f');
  beat('Gallery');
  await drive(.83,-.85,.27);
  await drive(4.12,-.85,.28);
  await wait(()=>document.querySelector('#room')?.textContent==='HQ CORRIDOR');
  const startYaw=(await snap()).yaw;
  await page.keyboard.press('c');
  await wait(y=>Math.abs(lockdown.snapshot.yaw-y-Math.PI/2)<.045,startYaw);
  await shot('corridor');
  await drive(4.75,-4.22,.29);
  await page.keyboard.press('e');
  await wait(()=>lockdown.snapshot.gate);
  await drive(4.75,-6.38,.28);
  beat('Underbelly');
  await page.keyboard.press('e');
  await wait(()=>lockdown.snapshot.floor==='underbelly');
  await page.keyboard.press('f');
  await delay(530);
  await shot('underbelly');
  await drive(4.75,-13.12,.27);
  await page.keyboard.press('e');
  await wait(()=>lockdown.snapshot.tunnelGate);
  await drive(4.75,-16.50,.27);
  await drive(8.8,-16.54,.29);
  await shot('underbelly-junction');
  await drive(11.96,-16.54,.27);
  await page.keyboard.press('e');
  await wait(()=>lockdown.snapshot.floor==='surface'&&lockdown.snapshot.x>10);
  await delay(720);
  await shot('service-return');
  console.log('Both floors, flashlight aim, both gates and east return verified');
} catch(error) {
  console.error(error);
  errors.push(error.message);
} finally {
  capturing=false;
  await cdp.send('Page.stopScreencast').catch(()=>{});
  try {
    const audio=await page.evaluate(async()=>{
      const recording=window.gameplayRecorder;
      if(!recording)return null;
      const data=await new Promise(resolve=>{
        recording.recorder.onstop=()=>{
          const file=new FileReader();
          file.onload=()=>resolve(file.result.split(',')[1]);
          file.readAsDataURL(new Blob(recording.chunks,{type:'audio/webm'}));
        };
        recording.recorder.stop();
      });
      return {start:recording.start,data};
    });
    if(audio){
      writeFileSync(join(out,'gameplay-audio.webm'),Buffer.from(audio.data,'base64'));
      writeFileSync(join(out,'audio-start.txt'),String(audio.start));
    }
  } catch(error){console.log('Audio stream',error.message);}
  writeFileSync(join(out,'timing.json'),JSON.stringify({frames,beats,errors},null,2));
  await browser.close();
  if(errors.length)process.exitCode=1;
  console.log(`Captured ${frames.length} actual browser frames`);
}

import { chromium } from 'playwright-core';
import { writeFile } from 'node:fs/promises';

const native=process.env.NATIVE_GRAPHICS==='1';
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM||'/usr/bin/chromium',
  args:['--no-sandbox',...(native?[]:['--use-angle=swiftshader','--enable-unsafe-swiftshader'])],
});
const runs=[];
const root=process.env.SLICE_URL||'http://127.0.0.1:3000/v0.2/';
const errors=[];
const seconds=Number(process.env.SAMPLE_SECONDS||18);
try {
  for(const touch of [false,true]){
    const viewport=touch?{width:844,height:390}:{width:960,height:540};
    const page=await browser.newPage({viewport,hasTouch:touch,isMobile:touch,deviceScaleFactor:touch?2:1});
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(`${root}?dev=1&quality=low${touch?'&touch=1':''}`);
    await page.waitForFunction(()=>window.lockdown?.snapshot.metrics.calls>0,{},{timeout:30000});
    await page.waitForTimeout(9000);
    if(touch)await page.screenshot({path:'evidence/v0.2/mobile-landscape.jpg',quality:91});
    await page.keyboard.press('F3');
    for(const count of [1,6]){
      await page.selectOption('#debug-actors',String(count));
      await page.waitForFunction(n=>lockdown.snapshot.actors===n,count,{timeout:20000});
      await page.keyboard.press('F3');
      await page.waitForTimeout(3750);
      const sample=await page.evaluate(async seconds=>{
        const frames=[],state=[];
        return await new Promise(resolve=>{
          let start=0, previous=0;
          function frame(now){
            if(!start){start=previous=now;}
            else{
              frames.push(now-previous);previous=now;
              if(frames.length%8===1){
                const s=lockdown.snapshot;
                state.push({width:s.width,height:s.height,triangles:s.metrics.triangles,calls:s.metrics.calls,visibleActors:s.visibleActors});
              }
            }
            if(now-start<seconds*1000){requestAnimationFrame(frame);return;}
            const sorted=Array.from(frames).sort((a,b)=>a-b);
            resolve({
              frames:frames.length,seconds:(now-start)/1000,fps:frames.length*1000/(now-start),
              p50Ms:sorted[Math.floor(sorted.length*.50)],p95Ms:sorted[Math.floor(sorted.length*.95)],
              maxMs:sorted.at(-1),state,
            });
          }
          requestAnimationFrame(frame);
        });
      },seconds);
      runs.push({viewport,emulatedTouch:touch,preset:'low',actors:count,...sample});
      console.log(touch?'Emulated touch':'Desktop', count, sample.fps.toFixed(2), sample.p95Ms.toFixed(0));
      await writeFile('evidence/v0.2/performance.json',JSON.stringify({chromium:browser.version(),backend:native?'Browser default path':'SwiftShader software WebGL',runs,errors},null,2)+'\n');
      await page.keyboard.press('F3');
    }
    await page.close();
  }
  if(errors.length)throw Error(errors.join('; '));
} finally {await browser.close();}

import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { writeFile } from 'node:fs/promises';
import { makeServer } from '../server/http.js';

const build=process.argv[2],output=process.argv[3];
const server=makeServer({desktopRoot:build});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}/realtime/`;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-precise-memory-info']});
const page=await browser.newPage({viewport:{width:1000,height:560},acceptDownloads:true});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
  await page.goto(url+'?dev=1');
  await page.waitForFunction(()=>window.realtime?.stats.calls>0);
  await page.locator('#prepare-files').click();
  await page.waitForFunction(()=>document.querySelector('#lobby-message').textContent.includes('Game files verified'),null,{timeout:30000});
  const cache=await page.evaluate(async()=>{
    const expected=await fetch('lockdown-package.json').then(r=>r.json());
    const store=await caches.open('lockdown-static-'+expected.version);
    const keys=await store.keys();
    return {version:expected.version,expected:expected.assets.length,found:keys.length-1,
      bytes:expected.assets.reduce((n,file)=>n+file.bytes,0),
      privateCached:keys.some(req=>new URL(req.url).pathname.includes('/api/'))};
  });
  assert.equal(cache.expected,cache.found);
  assert.equal(cache.privateCached,false);
  const standard=await page.evaluate(()=>realtime.report());
  await page.locator('.lobby-tools button[data-act=settings]').click();
  await page.getByLabel('Graphics').selectOption('compatibility');
  await page.waitForFunction(()=>realtime.stats.quality==='compatibility');
  assert.equal((await page.evaluate(()=>realtime.report())).graphics.fps,30);
  await page.getByLabel('Graphics').selectOption('custom');
  await page.getByLabel('Frame cap').selectOption('120');
  await page.getByLabel('Textures').selectOption('compressed');
  await page.waitForFunction(()=>realtime.stats.textureTier==='compressed'||realtime.stats.textureFallback,null,{timeout:18000});
  const compressed=await page.evaluate(()=>realtime.report());
  assert.equal(compressed.graphics.fps,120);
  await page.locator('#close-panel').click();
  await page.keyboard.press('F3');
  await page.locator('#perf-graph').waitFor({state:'visible'});
  const download=page.waitForEvent('download');
  await page.locator('#perf-export').click();
  assert.equal((await download).suggestedFilename(),'lockdown-performance.json');
  await page.evaluate(()=>{
    const gl=document.querySelector('#world canvas').getContext('webgl2');
    window.testContext=gl.getExtension('WEBGL_lose_context');
    window.testContext.loseContext();
  });
  await page.locator('#graphics-message').waitFor({state:'visible'});
  await page.evaluate(()=>window.testContext.restoreContext());
  await page.locator('#graphics-message').waitFor({state:'hidden'});
  const contextRestored=await page.evaluate(()=>!document.querySelector('#world canvas').getContext('webgl2').isContextLost());
  assert.ok(contextRestored);
  assert.deepEqual(errors,[]);
  let installation;
  const cdp=await page.context().newCDPSession(page);
  try{
    await cdp.send('PWA.install',{manifestId:url,installUrl:url});
    installation={available:true,method:'Chromium CDP PWA.install'};
  }catch(error){installation={available:false,reason:error.message};}
  const results={cache,standard,compressed,contextRestored,installation,errors};
  await writeFile(output,JSON.stringify(results,null,2));
  console.log(JSON.stringify({cache,contextRestored,installation,gpuCompression:compressed.frame.textureTier,
    textureBytes:{standard:standard.resources.estimatedTextureBytes,compressed:compressed.resources.estimatedTextureBytes}},null,2));
}finally{
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { ROOMS } from '../shared/world.js';

const target=resolve(process.argv[2]??'headquarters-captures');
const project=resolve(process.env.HQ_SOURCE??resolve(import.meta.dirname,'../..'));
const zones=process.env.HQ_ZONES?.split(',')??[...ROOMS.map(room=>room.id),'gallery','underbelly'];
const modes=process.env.HQ_STATES?.split(',')??['powered','beam'];
const presets=process.env.HQ_PRESETS?.split(',')??['high'];
await mkdir(target,{recursive:true});
const server=await createServer({configFile:resolve(project,'vite.realtime.config.js'),
  cacheDir:resolve(target,'.vite-cache'),
  server:{host:'127.0.0.1',port:0,hmr:false}});
await server.listen();
let browser;
const results=[],errors=[];
try{
  browser=await chromium.launch({executablePath:process.env.CHROMIUM??'/usr/bin/chromium',
    args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1024,height:576},deviceScaleFactor:1});
  await page.route('**/favicon.ico',route=>route.fulfill({status:204}));
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  page.on('response',response=>{if(response.status()>=400)errors.push(`${response.status()} ${response.url()}`);});
  for(const quality of presets){
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/realtime/performance/benchmark.html?quality=${quality}&scale=.8&rigs=roster&lod=lod2`);
    await page.waitForFunction(()=>window.bench);
    for(const zone of zones)for(const mode of modes){
      if(zone.startsWith('underbelly')&&mode==='powered')continue;
      const file=`${quality}-${zone}-${mode}.png`;
      const capture=await page.evaluate(scenario=>bench.capture(scenario),`hq-room-${zone}-${mode}`);
      assert.equal(capture.actorRigs,1,file+' rendered one playable rig');
      await page.screenshot({path:resolve(target,file)});
      results.push({zone,mode,quality,file,capture});
      console.log(file,capture.calls,capture.triangles);
    }
  }
  assert.deepEqual(errors,[]);
}finally{
  await writeFile(resolve(target,'measurements.json'),JSON.stringify({results,errors},null,2));
  await browser?.close();
  await server.close();
}

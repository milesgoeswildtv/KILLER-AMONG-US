import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scenes } from './frame-fixtures.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const outfile=process.argv[2];
const api=process.env.LOCKDOWN_API??'webgl';
const size=process.env.LOCKDOWN_VIEWPORT==='touch'?{width:844,height:390}:{width:1152,height:648};
const shell=await createServer({configFile:resolve(root,'vite.realtime.config.js'),server:{host:'127.0.0.1',port:0,strictPort:true,hmr:false}});
await shell.listen();
const chosen=process.env.LOCKDOWN_SCENES?.split(',')??scenes;
const chromiumArgs=['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-precise-memory-info'];
if(process.env.LOCKDOWN_GPU_PROBE)chromiumArgs.push('--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:chromiumArgs});
const captures=[];
const errors=[];
const page=await browser.newPage({viewport:size,deviceScaleFactor:1,isMobile:process.env.LOCKDOWN_VIEWPORT==='touch',hasTouch:process.env.LOCKDOWN_VIEWPORT==='touch'});
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
page.on('console',e=>{
  if(e.type()==='error'&&/WebGLProgram|VALIDATE_STATUS|GL_INVALID/.test(e.text())){
    errors.push(e.text());console.error(e.text());
  }
});
const session=await page.context().newCDPSession(page);
let data;
try{
  const query=new URLSearchParams({api,quality:process.env.LOCKDOWN_QUALITY??'standard',scale:process.env.LOCKDOWN_SCALE??'1',
    lod:process.env.LOCKDOWN_LOD??'lod2',flashBudget:process.env.LOCKDOWN_FLASH_BUDGET??'1',
    rigs:process.env.LOCKDOWN_RIGS??'legacy',portable:process.env.LOCKDOWN_VIEWPORT==='touch'?'1':'0'});
  if(process.env.LOCKDOWN_SHADOW)query.set('shadow',process.env.LOCKDOWN_SHADOW);
  if(process.env.LOCKDOWN_ART)query.set('art',process.env.LOCKDOWN_ART);
  await page.goto(`http://127.0.0.1:${shell.httpServer.address().port}/realtime/performance/benchmark.html?${query}`);
  await page.waitForFunction(()=>window.bench,{},{timeout:15000});
  data=await page.evaluate(async()=>({api:bench.api,adapter:bench.adapter,webgpu:await bench.probe(),initializationMs:bench.initializationMs,ua:navigator.userAgent,options:location.search}));
  console.log(data);
  if(process.env.LOCKDOWN_PROFILE){await session.send('Profiler.enable');await session.send('Profiler.start');}
  for(const scenario of chosen){
    const sample=await page.evaluate(([s,ms,warm])=>bench.run(s,ms,warm),[scenario,Number(process.env.LOCKDOWN_SAMPLE_MS??2750),Number(process.env.LOCKDOWN_WARM_MS??3300)]);
    captures.push(sample);
    console.log(scenario,sample.fps.toFixed(1),sample.calls.mean.toFixed(0),sample.details.width,sample.details.height,sample.renderCpuMs.mean.toFixed(2));
    if(process.env.LOCKDOWN_SCREEN_DIR)await page.screenshot({path:`${process.env.LOCKDOWN_SCREEN_DIR}/${scenario}.png`});
  }
  data.resourceBudget=await page.evaluate(()=>bench.resourceBudget());
  if(process.env.LOCKDOWN_RECYCLE==='1')data.cycles=await page.evaluate(()=>bench.recycle());
  if(errors.length)throw Error('The renderer logged errors during the benchmark');
  if(process.env.LOCKDOWN_PROFILE){
    const {profile}=await session.send('Profiler.stop');
    await writeFile(outfile.replace(/\.json$/,'')+'.cpuprofile',JSON.stringify(profile));
  }
}finally{
  await writeFile(outfile,JSON.stringify({viewport:size,...data,captures,errors},null,2));
  await browser.close();
  await shell.close();
}

import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const output=resolve(process.argv[2]??'/tmp/kau-studio-captures');
await mkdir(output,{recursive:true});
const server=await createServer({
  configFile:resolve(import.meta.dirname,'../../vite.realtime.config.js'),
  server:{host:'127.0.0.1',port:0,hmr:false},
});
await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM??'/usr/bin/chromium',
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const reports=[];
try{
  const page=await browser.newPage({viewport:{width:1024,height:576},deviceScaleFactor:1});
  page.on('pageerror',error=>console.error(error.message));
  for(const art of [0,1]){
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/realtime/performance/benchmark.html?art=${art}&quality=medium&scale=.8&rigs=roster&lod=high`);
    await page.waitForFunction(()=>window.bench);
    for(const name of ['full','partial','blackout','dark','lockdown','workshop']){
      const data=await page.evaluate(name=>bench.capture(name==='workshop'?name:'studio-'+name),name);
      const file=`${art?'studio':'original'}-${name}.png`;
      await page.screenshot({path:resolve(output,file)});
      reports.push({file,drawCalls:data.calls,triangles:data.triangles,rigs:data.actorRigs,width:data.width,height:data.height});
      console.log(file,JSON.stringify(reports.at(-1)));
    }
  }
}finally{
  await writeFile(resolve(output,'capture-metrics.json'),JSON.stringify(reports,null,2));
  await browser.close();
  await server.close();
}

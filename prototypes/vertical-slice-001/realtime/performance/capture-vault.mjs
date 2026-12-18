import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const out=resolve(process.argv[2]??'/tmp/kau-vault-captures');
const root=resolve(process.env.VAULT_SOURCE??resolve(import.meta.dirname,'../..'));
await mkdir(out,{recursive:true});
const server=await createServer({configFile:resolve(root,'vite.realtime.config.js'),
  server:{host:'127.0.0.1',port:0,hmr:false}});
await server.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM??'/usr/bin/chromium',
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const modes=(process.env.VAULT_SCENES??'powered,beam,dark,door').split(',');
const sampleMs=Number(process.env.VAULT_SAMPLE_MS??8500);
const results=[];
const revision=process.env.VAULT_REVISION??'development';
const faults=[];
try{
  const page=await browser.newPage({viewport:{width:1024,height:576},deviceScaleFactor:1});
  await page.route('**/favicon.ico',route=>route.fulfill({status:204}));
  page.on('response',reply=>{if(reply.status()>=400&&!reply.url().endsWith('/favicon.ico'))faults.push(reply.status()+' '+new URL(reply.url()).pathname);});
  page.on('pageerror',error=>faults.push(error.message));
  page.on('console',msg=>{if(msg.type()==='error')faults.push(msg.text());});
  for(const quality of (process.env.VAULT_PRESETS??'medium,low').split(',')){
    const url='http://127.0.0.1:'+server.httpServer.address().port;
    const query='?quality='+quality+'&scale=.8&rigs=roster&lod=high';
    await page.goto(url+'/realtime/performance/benchmark.html'+query);
    await page.waitForFunction(()=>window.bench);
    for(const mode of modes){
      const capture=await page.evaluate(mode=>bench.capture('vault-'+mode),mode);
      const file=quality+'-'+mode+'.png';
      await page.screenshot({path:resolve(out,file)});
      const sample=sampleMs>0&&(mode==='powered'||mode==='beam')?
        await page.evaluate(({mode,sampleMs})=>bench.run('vault-'+mode,sampleMs,1300),{mode,sampleMs}):null;
      const environment=await page.evaluate(()=>({adapter:bench.adapter,userAgent:navigator.userAgent,
        initializationMs:bench.initializationMs,resources:bench.resourceBudget()}));
      results.push({revision,quality,mode,file,capture,sample,environment});
      console.log(file,capture.calls+' draws',capture.triangles+' triangles',sample?sample.fps.toFixed(1)+' FPS':'');
    }
  }
  assert.deepEqual(faults,[]);
}finally{
  await writeFile(resolve(out,'measurements.json'),JSON.stringify({results,faults},null,2));
  await browser.close();
  await server.close();
}

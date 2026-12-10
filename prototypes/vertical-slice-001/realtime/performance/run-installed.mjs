import assert from 'node:assert/strict';
import { mkdtemp,writeFile } from 'node:fs/promises';
import { join,resolve,dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const profile=await mkdtemp(join(tmpdir(),'lockdown-installed-lab-'));
const project=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const server=await createServer({configFile:join(project,'vite.realtime.config.js'),server:{host:'127.0.0.1',port:0,strictPort:true}});
await server.listen();
const root=`http://127.0.0.1:${server.httpServer.address().port}/realtime/`;
const fixture=root+'performance/benchmark.html?quality=standard&api=webgl';
const context=await chromium.launchPersistentContext(profile,{
  executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,viewport:{width:1152,height:648},
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
  env:{...process.env,XDG_DATA_HOME:join(profile,'data'),XDG_CONFIG_HOME:join(profile,'config')},
});
const page=context.pages()[0]??await context.newPage();
const output={fixture,requestedViewport:{width:1152,height:648}};
try{
  await page.goto(root);
  const session=await context.newCDPSession(page);
  await session.send('PWA.install',{manifestId:root,installUrl:root});
  const launched=context.waitForEvent('page',{timeout:12000});
  await session.send('PWA.launch',{manifestId:root,url:fixture});
  const installed=await launched;
  await installed.waitForFunction(()=>window.bench);
  output.displayMode=await installed.evaluate(()=>matchMedia('(display-mode: standalone)').matches);
  assert.equal(output.displayMode,true,'The installed target must report standalone display mode.');
  output.installed=await installed.evaluate(()=>bench.run('casino-6',5000,4000));
  await installed.close();
  await page.goto(fixture);
  await page.waitForFunction(()=>window.bench);
  output.browser=await page.evaluate(()=>bench.run('casino-6',5000,4000));
  output.equivalentResolution=output.installed.details.width===output.browser.details.width&&
    output.installed.details.height===output.browser.details.height;
}catch(error){output.error=error.message;}
finally{
  await writeFile(process.argv[2],JSON.stringify(output,null,2));
  console.log(JSON.stringify({displayMode:output.displayMode,error:output.error,
    installedFps:output.installed?.fps,browserFps:output.browser?.fps,equivalentResolution:output.equivalentResolution},null,2));
  await context.close();
  await server.close();
}

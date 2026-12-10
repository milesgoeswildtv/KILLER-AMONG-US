import { chromium } from 'playwright-core';
import { writeFile } from 'node:fs/promises';

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
  args: ['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
try {
  const page=await browser.newPage({viewport:{width:480,height:320}});
  await page.goto((process.env.SLICE_URL||'http://127.0.0.1:3000/v0.2/')+'?dev=1&quality=low');
  await page.waitForFunction(()=>!!window.lockdown,{},{timeout:30000});
  const data=await page.evaluate(()=>window.lockdown.exportEnvironment());
  await writeFile('production/workshop-corridor.glb',Buffer.from(data.glb,'base64'));
  await writeFile('production/navigation.json',JSON.stringify(data.navigation,null,2)+'\n');
} finally {
  await browser.close();
}

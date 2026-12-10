import { chromium } from 'playwright-core';

const root=process.env.SLICE_URL||'http://127.0.0.1:3000/v0.2/';
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage({viewport:{width:790,height:640}});
  for(const view of ['front','rear','left','right','three_front','three_rear','pose']){
    await page.goto(`${root}?dev=1&quality=low&inspect=${view}`);
    await page.waitForFunction(()=>window.lockdown?.snapshot.metrics.calls>0,{},{timeout:30000});
    await page.screenshot({path:`evidence/v0.2/character-${view}.jpg`,quality:94,timeout:20000});
    console.log(view);
  }
  await page.goto(`${root}?dev=1&quality=standard`);
  await page.waitForFunction(()=>window.lockdown?.snapshot.metrics.calls>0,{},{timeout:30000});
  await page.screenshot({path:'evidence/v0.2/workshop-standard.jpg',quality:94,timeout:20000});
}finally {await browser.close();}

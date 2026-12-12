import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { BLACKOUT_RULES } from '../shared/config.js';
import { GENERATORS, distance, point } from '../shared/world.js';
import { ROSTER } from '../server/match.js';
import { route } from '../server/navigation.js';
import { makeServer } from '../server/http.js';

const modified=process.env.GRAPHICS_BUILD;
const baseline=process.env.GRAPHICS_BASELINE;
const out=process.env.GRAPHICS_EVIDENCE??'/tmp/graphics-2-evidence';
const sampleMs=Number(process.env.GRAPHICS_SAMPLE_MS??3800);
const rules={...BLACKOUT_RULES,repair:8,skillCheckMinInterval:120,skillCheckMaxInterval:120};
const server=makeServer({rules,desktopRoot:modified});
const clients=[];
let browser;
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port+'/realtime/';
const contentTypes={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json',
  '.webp':'image/webp','.png':'image/png','.glb':'model/gltf-binary','.ktx2':'image/ktx2','.wasm':'application/wasm',
  '.ogg':'audio/ogg','.m4a':'audio/mp4'};
const measures=[];
const failures=[];
function log(message){console.log(message);}
async function req(path,body,token){
  const reply=await fetch(base+'api/'+path,{method:'POST',headers:{'Content-Type':'application/json',
    ...(token&&{Authorization:'Bearer '+token})},body:JSON.stringify(body)});
  assert.ok(reply.ok,await reply.clone().text());
  return reply.json();
}
async function sync(client,command,input){
  const result=await req('sync',{matchId:client.state.matchId,command,input},client.token);
  assert.equal(result.notice,undefined);
  client.state=result.state;
  return result.state;
}
async function walk(client,goal){
  const world={rules,gates:{},generators:{}};
  const path=route(world,client.state.me,goal,.06);
  assert.ok(path,'Authoritative route to '+JSON.stringify(goal));
  let seq=Math.max(client.seq??0,client.state.me.ack??0),cursor=0;
  const deadline=Date.now()+Math.max(11000,path.distance*1250);
  while(cursor<path.path.length&&Date.now()<deadline){
    const me=client.state.me,at=path.path[cursor],d=distance(me,at);
    if(d<.14){cursor++;continue;}
    const speed=Math.min(1,d*4.5)/d;
    await sync(client,undefined,{seq:++seq,x:(at.x-me.x)*speed,z:(me.z-at.z)*speed,yaw:0,aim:null,sprint:false});
    await wait(55);
  }
  const me=client.state.me;
  await sync(client,undefined,{seq:++seq,x:0,z:0,yaw:0,aim:Math.atan2(GENERATORS.SW.x-me.x, GENERATORS.SW.z-me.z),sprint:false});
  client.seq=seq;
  assert.ok(distance(client.state.me,goal)<.32,`Server player reached goal ${JSON.stringify({at:client.state.me,goal})}`);
}
const pageState=page=>page.evaluate(()=>window.realtime.state);
async function open(client,preset,{original=false,mobile=false}={}){
  const page=await browser.newPage(mobile?{isMobile:true,hasTouch:true,deviceScaleFactor:2,viewport:{width:844,height:390}}:
    {deviceScaleFactor:1,viewport:{width:1280,height:720}});
  page.on('pageerror',error=>failures.push(error.message));
  page.on('console',entry=>{if(entry.type()==='error'&&!entry.text().includes('net::ERR_ABORTED'))failures.push(entry.text());});
  if(original)await page.route(base+'**',async r=>{
    const url=new URL(r.request().url());
    if(url.pathname.includes('/api/'))return r.continue();
    const rel=decodeURIComponent(url.pathname.slice('/realtime/'.length))||'index.html';
    if(!/^[\w./-]+$/.test(rel)||rel.split('/').includes('..'))return r.continue();
    try{
      await r.fulfill({body:await readFile(join(baseline,rel)),contentType:contentTypes[extname(rel)]??'application/octet-stream'});
    }catch{await r.continue();}
  });
  await page.addInitScript(({token,preset})=>{
    sessionStorage.setItem('lockdown-realtime-seat-v1',token);
    localStorage.setItem('lockdown-realtime-display-v1',JSON.stringify({quality:preset,audio:{muted:true}}));
  },{token:client.token,preset});
  const started=Date.now();
  await page.goto(base+'?dev=1');
  await page.waitForFunction(()=>window.realtime?.state?.phase==='active'&&window.realtime.stats.calls>0,undefined,{timeout:30000});
  await page.keyboard.press('F3');
  await page.locator('#metrics').evaluate(el=>{el.style.visibility='hidden';});
  return {page,readyMs:Date.now()-started};
}
async function aim(page,{at,rotation=''}={}){
  if(rotation)await page.keyboard.press(rotation);
  if(at){
    const coordinates=await page.evaluate(({at})=>{
      const me=window.realtime.state.me;
      // Orthographic projection of a ground target with the established framing and default yaw.
      const yaw=.48,scale=innerHeight/(Math.max(6.3,12/(innerWidth/innerHeight))/1.5);
      const dx=at.x-me.x+Math.sin(yaw)*.76/1.5,dz=at.z-me.z+Math.cos(yaw)*.76/1.5;
      return {x:innerWidth/2+(dx*Math.cos(yaw)-dz*Math.sin(yaw))*scale,
        y:innerHeight/2+((dx*Math.sin(yaw)+dz*Math.cos(yaw))*.5+.95*Math.sqrt(.75))*scale};
    },{at});
    await page.mouse.move(Math.max(3,Math.min(coordinates.x,1276)),Math.max(3,Math.min(coordinates.y,718)));
  }
}
async function beam(page,on){
  if((await pageState(page)).me.flash!==on)await page.keyboard.press('f');
  await page.waitForFunction(on=>window.realtime.state.me.flash===on,on);
}
async function frame(page,name){
  await page.screenshot({path:join(out,name+'.jpg'),quality:92,timeout:30000});
}
async function quality(page,value){
  await page.keyboard.press('Escape');
  await page.getByLabel('Gameplay graphics').selectOption(value);
  await page.locator('#close-panel').click();
  await page.waitForFunction(value=>window.realtime.stats.quality===value,value,{timeout:20000});
}
async function measure(ctx,name){
  const {page,readyMs}=ctx;
  const result=await page.evaluate(async duration=>{
    const began=performance.now(),samples=[];
    let last=performance.now(),previous,elapsed;
    while(performance.now()-began<duration){
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const m=window.realtime.stats;
      if(m!==previous&&m.frameTime>0){previous=m;samples.push({ms:m.frameTime,cpu:m.cost,gpu:m.gpu,calls:m.calls,tris:m.triangles,
        textures:m.textures,passes:m.gradePasses,resolution:[m.width,m.height],actors:m.actors});}
      elapsed=performance.now()-last;
    }
    const values=samples.map(m=>m.ms).sort((a,b)=>a-b);
    const mean=values.reduce((a,b)=>a+b,0)/values.length;
    return {samples:samples.length,meanFrameMs:mean,fps:1000/mean,p95Ms:values[Math.ceil(values.length*.95)-1],
      wallSeconds:elapsed/1000,samplesTail:samples.at(-1),details:window.realtime.stats,budget:window.realtime.report().resources};
  },sampleMs);
  measures.push({name,readyMs,...result});
  log(`${name}: ${result.fps.toFixed(1)} FPS, ${Math.round(result.meanFrameMs)} ms, ${result.samplesTail?.calls} calls`);
}
try{
  await mkdir(out,{recursive:true});
  browser=await chromium.launch({executablePath:process.env.CHROMIUM??'/usr/bin/chromium',
    args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const host=await req('create',{});
  clients.push(host,...await Promise.all(Array.from({length:5},()=>req('join',{code:host.state.code}))));
  for(const [i,client] of clients.entries()){
    await sync(client,{act:'choose',character:ROSTER[i].id});
    await sync(client,{act:'ready',ready:true});
  }
  await sync(host,{act:'start'});await wait(3200);
  await Promise.all(clients.map(client=>sync(client)));
  const spot=point(10.5,46.5);
  const survivor=clients.filter(client=>client.state.me.role==='Survivor')
    .sort((a,b)=>distance(a.state.me,spot)-distance(b.state.me,spot))[0];
  log('Walking the nearest Survivor to the Workshop with valid server inputs.');
  await walk(survivor,spot);
  const low=await open(survivor,'low');
  await aim(low.page,{at:GENERATORS.SW});await beam(low.page,true);
  if(process.env.GRAPHICS_SMOKE==='1'){
    await quality(low.page,'ultra');await wait(1900);await frame(low.page,'smoke-ultra');
    assert.deepEqual(failures,[]);
  }else{
    await low.page.close();
    if(baseline){
      const context=await open(survivor,'ultra',{original:true});
      await aim(context.page,{at:GENERATORS.SW});await beam(context.page,true);await wait(1000);
      await frame(context.page,'01-before-flashlight');
      await measure(context,'baseline-flashlight');
      await context.page.close();
    }
    const context=await open(survivor,'ultra');
    const page=context.page;
    await aim(page,{at:GENERATORS.SW});await beam(page,true);
    for(const preset of ['low','medium','high','ultra']){
      await quality(page,preset);await wait(1300);
      await frame(page,'flashlight-'+preset);
      await measure(context,preset+'-flashlight');
    }
    await beam(page,false);await wait(700);await frame(page,'02-after-blackout-dark');
    for(const path of ['low','ultra']){
      await quality(page,path);
      const dark=await pageState(page);
      assert.deepEqual(dark.quadrants,{NW:false,NE:false,SW:false,SE:false});
      assert.deepEqual(dark.actors,[],'Unlit remote actors remain filtered across presets');
    }
    await aim(page,{at:GENERATORS.SW});await beam(page,true);
    await sync(survivor,{act:'interact',kind:'repair',id:'SW'});
    await page.waitForFunction(()=>window.realtime.state.me.action?.kind==='repair');
    await wait(1300);
    await frame(page,'03-after-generator-repair');
    await page.waitForFunction(()=>window.realtime.state.quadrants.SW,undefined,{timeout:25000});
    const snapshot=await pageState(page);
    assert.deepEqual(snapshot.quadrants,{NW:false,NE:false,SW:true,SE:false});
    await beam(page,false);await wait(1000);
    await frame(page,'04-after-workshop-powered');
    await measure(context,'ultra-powered');
    for(const preset of ['low','medium','high']){
      await quality(page,preset);await wait(800);
      await frame(page,'powered-'+preset);
    }
    await page.close();
    if(baseline){
      const before=await open(survivor,'ultra',{original:true});
      await wait(600);await frame(before.page,'05-before-workshop-powered');await before.page.close();
    }
    await sync(survivor);
    await walk(survivor,point(17,48));
    const corridor=await open(survivor,'ultra');
    await wait(1000);await frame(corridor.page,'06-after-service-corridor');await corridor.page.close();
    const phone=await open(survivor,'low',{mobile:true});
    assert.ok(await phone.page.locator('#joystick').isVisible());
    await wait(800);await frame(phone.page,'07-mobile-emulation-low');await measure(phone,'mobile-viewport-low');
    assert.deepEqual(failures,[]);
  }
}finally{
  if(failures.length)console.error(failures);
  await writeFile(join(out,'graphics-2-measurements.json'),JSON.stringify({measurements:measures,failures},null,2));
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}

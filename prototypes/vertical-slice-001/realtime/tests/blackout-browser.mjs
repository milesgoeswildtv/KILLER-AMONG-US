import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { BLACKOUT_RULES } from '../shared/config.js';
import { GENERATORS, distance } from '../shared/world.js';
import { ROSTER } from '../server/match.js';
import { route } from '../server/navigation.js';
import { makeServer } from '../server/http.js';

const out=process.env.BLACKOUT_ARTIFACTS??'/tmp/lockdown-blackout-browser';
const rules={...BLACKOUT_RULES,repair:40,skillCheckMinInterval:2,skillCheckMaxInterval:2};
const server=makeServer({rules});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const root=`http://127.0.0.1:${server.address().port}/realtime/`;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM??'/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const clients=[];
async function request(path,data,token){
  const response=await fetch(root+'api/'+path,{method:'POST',headers:{'Content-Type':'application/json',
    ...(token&&{Authorization:'Bearer '+token})},body:JSON.stringify(data)});
  assert.ok(response.ok,`${path} returned ${response.status}`);
  return response.json();
}
async function sync(client,command,input){
  const result=await request('sync',{matchId:client.state.matchId,command,input},client.token);
  assert.equal(result.notice,undefined);
  client.state=result.state;
}

async function walk(client,goal){
  const world={rules,gates:{},generators:{}};
  const path=route(world,client.state.me,goal,1.18,{interaction:true});
  assert.ok(path,'Expected an unobstructed path to a generator');
  let cursor=0,seq=0;
  const deadline=Date.now()+Math.max(12000,path.distance*900);
  while(cursor<path.path.length&&Date.now()<deadline){
    const me=client.state.me,at=path.path[cursor];
    const d=distance(me,at);
    if(d<.16){cursor++;continue;}
    const scale=Math.min(1,d*5)/d;
    await sync(client,undefined,{seq:++seq,x:(at.x-me.x)*scale,z:(me.z-at.z)*scale,yaw:0,aim:null,sprint:true});
    await wait(65);
  }
  await sync(client,undefined,{seq:++seq,x:0,z:0,yaw:0,aim:null,sprint:false});
  assert.ok(distance(client.state.me,goal)<1.65,'Server movement did not reach the generator');
}

try{
  await mkdir(out,{recursive:true});
  const fresh=await browser.newPage();
  try{
    await fresh.goto(root+'?dev=1');
    await fresh.waitForSelector('#archive-frames .archive-media');
    assert.equal(await fresh.locator('#world canvas').count(),0);
    assert.equal(await fresh.evaluate(()=>window.realtime.state),null);
    await fresh.locator('#ad-home [data-screen-target=create]').click();
    await fresh.locator('#create').click();
    await fresh.getByRole('button',{name:'Fill with bots'}).waitFor();
  }finally{await fresh.close();}
  const host=await request('create',{});
  clients.push(host,...await Promise.all(Array.from({length:5},()=>request('join',{code:host.state.code}))));
  assert.ok(clients.every(client=>!client.state.killer&&client.state.seats.every(seat=>!('role' in seat))));
  for(const [i,client] of clients.entries()){
    await sync(client,{act:'choose',character:ROSTER[i].id});
    await sync(client,{act:'ready',ready:true});
  }
  await sync(host,{act:'start'});
  await wait(3140);
  await Promise.all(clients.map(client=>sync(client)));
  const killer=clients.find(client=>client.state.me.role==='Killer');
  assert.ok(clients.every(client=>client.state.killer.id===killer.state.me.id));
  const team=clients.filter(client=>client!==killer).slice(0,2);
  const total=at=>team.reduce((sum,client)=>sum+distance(at,client.state.me),0);
  const [generator,location]=Object.entries(GENERATORS).sort((a,b)=>total(a[1])-total(b[1]))[0];
  await Promise.all(team.map(client=>walk(client,location)));
  const errors=[];
  const pages=await Promise.all(team.map((_,i)=>browser.newPage(i?{
    viewport:{width:844,height:390},isMobile:true,hasTouch:true,
  }:{viewport:{width:1000,height:620}})));
  for(const [i,page] of pages.entries()){
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',entry=>{if(entry.type()==='error')errors.push(entry.text());});
    await page.addInitScript(token=>sessionStorage.setItem('lockdown-realtime-seat-v1',token),team[i].token);
    await page.goto(root+'?dev=1');
    try{
      await page.waitForFunction(()=>window.realtime?.state?.phase==='active'&&window.realtime.stats.calls>0);
    }catch(error){
      const status=await page.evaluate(()=>({phase:window.realtime?.state?.phase,stats:window.realtime?.stats,
        message:document.querySelector('#lobby-message')?.textContent}));
      throw Error(`Browser seat ${i+1} did not render. ${JSON.stringify({status,errors})}`,{cause:error});
    }
  }
  const sample=page=>page.evaluate(()=>window.realtime.state);
  const mobile=pages[1];
  assert.ok(await mobile.locator('#joystick').isVisible());
  assert.deepEqual((await sample(pages[0])).quadrants,{NW:false,NE:false,SW:false,SE:false});
  await pages[0].screenshot({path:out+'/blackout.jpg',quality:90});
  await pages[0].keyboard.press('f');
  await mobile.getByRole('button',{name:'Toggle flashlight'}).tap();
  await Promise.all(pages.map(page=>page.waitForFunction(()=>window.realtime.state.me.flash)));
  await pages[0].screenshot({path:out+'/flashlight.jpg',quality:90});

  const repair=()=>Promise.all(team.map(client=>sync(client,{act:'interact',kind:'repair',id:generator})));
  await repair();
  await Promise.all(pages.map(async(page,i)=>{
    const button=page.getByRole('button',{name:/complete generator skill check/i});
    await button.waitFor();
    const bounds=await button.boundingBox();
    assert.ok(bounds.width>=44&&bounds.height>=44);
    const id=(await sample(page)).me.skillCheck.id;
    if(i)await button.tap();else await button.click();
    await page.waitForFunction(id=>window.realtime.state.me.skillCheck?.id!==id,id);
    const after=await sample(page);
    assert.equal(after.me.action.kind,'repair');
    assert.equal(after.me.action.tallies,0);
    assert.equal(after.me.hp,2);
  }));
  const waitForChecks=()=>Promise.all(pages.map(page=>page.waitForFunction(()=>window.realtime.state.me.skillCheck)));
  await waitForChecks();
  await Promise.all(team.map(client=>sync(client,{act:'cancel'})));
  await repair();
  await Promise.all(pages.map(page=>page.waitForFunction(()=>window.realtime.state.me.action?.tallies===2)));
  await waitForChecks();
  await Promise.all(team.map(client=>sync(client,{act:'cancel'})));
  await Promise.all(pages.map(page=>page.waitForFunction(()=>window.realtime.state.events.some(e=>e.type==='overload'))));
  const overload=await Promise.all(pages.map(sample));
  const events=overload.map(snapshot=>snapshot.events.filter(e=>e.type==='overload'));
  assert.ok(events.every(list=>list.length===1));
  assert.equal(events[0][0].id,events[1][0].id);
  assert.ok(overload.every(snapshot=>!snapshot.me.action&&!snapshot.me.skillCheck&&snapshot.generators[generator].progress===0));
  assert.ok(overload.every(snapshot=>snapshot.me.hp===1));
  assert.deepEqual(errors,[]);
  console.log('Six seats shared the reveal. Desktop and touch resolved private checks. Concurrent cancellations produced a single shared overload.');
}finally{
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}

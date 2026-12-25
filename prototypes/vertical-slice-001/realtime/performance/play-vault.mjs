import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, devices } from 'playwright-core';
import { makeServer } from '../server/http.js';
import { route } from '../server/navigation.js';
import { ROSTER } from '../server/match.js';
import { V6_RULES } from '../shared/config.js';
import { distance, GENERATORS, LOOT, point } from '../shared/world.js';

const build=resolve(process.argv[2]??'dist-realtime');
const out=resolve(process.argv[3]??'/tmp/kau-vault-playtest');
await mkdir(out,{recursive:true});
const rules={...V6_RULES,repair:8,lootSearch:2.5,skillCheckMinInterval:120,skillCheckMaxInterval:120};
const server=makeServer({desktopRoot:build,rules});
await new Promise((ready,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ready));
const base='http://127.0.0.1:'+server.address().port+'/realtime/';
const report={localRules:{repair:rules.repair,lootSearch:rules.lootSearch},checkpoints:[],browserErrors:[]};
const heroPair=process.env.VAULT_HERO_PAIR==='1';
const featured=new Set(['queenpin','hellbunny']);
let browser,heartbeat,context;
const later={timeout:60000};

async function request(endpoint,body,token){
  const response=await fetch(base+'api/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json',
    ...(token&&{Authorization:'Bearer '+token})},body:JSON.stringify(body)});
  assert.ok(response.ok,await response.clone().text());
  const result=await response.json();
  assert.equal(result.notice,undefined);
  return result;
}

async function sync(seat,command,input){
  seat.state=(await request('sync',{matchId:seat.state.matchId,command,input},seat.token)).state;
  return seat.state;
}

async function walk(seat,goal){
  const plan=route({rules,gates:{},generators:{}},seat.state.me,goal,.06);
  assert.ok(plan,'Server navigable route');
  let seq=seat.state.me.ack??0,cursor=0;
  const deadline=Date.now()+Math.max(14000,plan.distance*1650);
  const axis=value=>Math.min(1,Math.max(-1,value));
  while(cursor<plan.path.length&&Date.now()<deadline){
    const me=seat.state.me,step=plan.path[cursor],remaining=distance(me,step);
    if(remaining<.13){cursor++;continue;}
    const lastStep=cursor===plan.path.length-1;
    const speed=Math.min(lastStep?.46:1,remaining*4.5)/remaining;
    await sync(seat,undefined,{seq:++seq,x:axis((step.x-me.x)*speed),z:axis((me.z-step.z)*speed),
      yaw:0,aim:null,sprint:!lastStep&&remaining>.75});
    assert.equal(seat.state.me.ack,seq,'The server accepted navigation input');
    await wait(50);
  }
  const me=seat.state.me;
  await sync(seat,undefined,{seq:++seq,x:0,z:0,yaw:0,sprint:false,aim:Math.atan2(GENERATORS.NW.x-me.x,GENERATORS.NW.z-me.z)});
  assert.ok(distance(seat.state.me,goal)<.26,'Position reached on the authoritative server: '+JSON.stringify({goal,position:[seat.state.me.x,seat.state.me.z],cursor,path:plan.path.slice(cursor,cursor+2)}));
  console.log('Reached',goal.x,goal.z);
  report.checkpoints.push({x:seat.state.me.x,z:seat.state.me.z,target:goal,routeDistance:plan.distance});
}

async function open(seat,mobile=false){
  context=await browser.newContext(mobile?{...devices['iPhone 13']}:{
    viewport:{width:960,height:540},deviceScaleFactor:1,recordVideo:{dir:out,size:{width:960,height:540}},
  });
  const page=await context.newPage();
  page.on('pageerror',error=>report.browserErrors.push(error.message));
  page.on('console',msg=>{if(msg.type()==='error'&&/WebGLProgram|GL_INVALID|VALIDATE_STATUS/.test(msg.text()))report.browserErrors.push(msg.text());});
  await page.addInitScript(({token,quality})=>{
    sessionStorage.setItem('lockdown-realtime-seat-v1',token);
    localStorage.setItem('lockdown-realtime-display-v1',JSON.stringify({quality}));
  },{token:seat.token,quality:mobile?'low':'medium'});
  await page.goto(base+'?dev=1',{timeout:60000});
  await page.waitForFunction(()=>window.realtime?.state?.phase==='active'&&realtime.stats.actorRigs>=1,null,later);
  return page;
}

async function flashlight(page){
  const on=await page.evaluate(()=>realtime.state.me.flash);
  if(!on)await page.keyboard.press('f');
  await page.waitForFunction(()=>realtime.state.me.flash,null,later);
}

async function frame(page,name){
  await page.screenshot({path:resolve(out,name+'.png'),timeout:60000});
}

async function startMatch(){
  for(let attempt=0;attempt<6;attempt++){
    const host=await request('create',{});
    const seats=[host,...await Promise.all(Array.from({length:5},()=>request('join',{code:host.state.code})))];
    for(const [index,seat] of seats.entries()){
      await sync(seat,{act:'choose',character:ROSTER[index].id});
      await sync(seat,{act:'ready',ready:true});
    }
    await sync(host,{act:'start'});
    await wait(3400);
    await Promise.all(seats.map(seat=>sync(seat)));
    if(!heroPair||seats.filter(seat=>featured.has(seat.state.me.character)&&seat.state.me.role==='Survivor').length===2)return seats;
  }
  throw new Error('Could not obtain both featured Survivor roles in the test lobby.');
}

try{
  const seats=await startMatch();
  const active=point(8.5,7.5);
  const [player,partner]=seats.filter(seat=>seat.state.me.role==='Survivor'&&(!heroPair||featured.has(seat.state.me.character)))
    .sort((a,b)=>distance(a.state.me,active)-distance(b.state.me,active));
  let marching=null;
  report.seats=seats.length;
  report.character=player.state.me.character;
  heartbeat=setInterval(()=>{for(const seat of seats)if(seat!==player&&seat!==marching)void sync(seat).catch(()=>{});},2000);
  // Validate both existing openings and the exact existing NW interaction anchor.
  console.log('Walking the Vault entrances on the server.');
  await walk(player,point(9,15.5));
  await walk(player,point(9,14));
  await walk(player,point(18,11));
  await walk(player,point(16,11));
  await walk(player,active);
  if(heroPair){
    marching=partner;
    await walk(partner,point(9.5,8));
    marching=null;
  }

  browser=await chromium.launch({executablePath:process.env.CHROMIUM??'/usr/bin/chromium',
    args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await open(player);
  const video=page.video();
  await frame(page,'live-vault-blackout');
  await flashlight(page);
  await frame(page,'live-vault-flashlight');

  await sync(player,{act:'interact',kind:'repair',id:'NW'});
  await page.waitForFunction(()=>realtime.state.me.action?.kind==='repair',null,later);
  await frame(page,'live-vault-repair');
  await page.waitForFunction(()=>realtime.state.generators.NW.online,null,later);
  await page.keyboard.press('f');
  await page.waitForFunction(()=>!realtime.state.me.flash,null,later);
  await wait(1200);
  const state=await page.evaluate(()=>realtime.state);
  assert.deepEqual(state.quadrants,{NW:true,NE:false,SW:false,SE:false});
  report.quadrants=state.quadrants;
  if(heroPair){
    await page.waitForFunction(character=>realtime.stats.actorRigs>=2&&realtime.state.actors.some(actor=>actor.character===character),
      partner.state.me.character,later);
    report.visiblePair=[player.state.me.character,partner.state.me.character];
  }
  await frame(page,'live-vault-powered');
  const target=LOOT.find(item=>item.id==='loot:vault:1');
  assert.ok(distance(state.me,target)<rules.reach,'Search location reachable from repair position');
  await sync(player,{act:'interact',kind:'loot',id:target.id});
  await page.waitForFunction(id=>realtime.state.loot.some(item=>item.id===id&&item.searched),target.id,later);
  report.searched=target.id;
  await frame(page,'live-vault-loot');

  const origin=await page.evaluate(()=>realtime.state.me);
  await page.keyboard.down('d');
  await wait(1150);
  await page.keyboard.up('d');
  await page.waitForFunction(at=>Math.hypot(realtime.state.me.x-at.x,realtime.state.me.z-at.z)>.2,origin,later);
  report.keyboard=true;
  await frame(page,'live-vault-traversal');
  await context.close();
  await video.saveAs(resolve(out,'vault-gameplay.webm'));
  console.log('Opening the same match with a touch viewport.');
  const phone=await open(player,true);
  const start=await phone.evaluate(()=>realtime.state.me);
  const stick=phone.locator('#joystick');
  const bounds=await stick.boundingBox();
  assert.ok(bounds);
  for(const sign of [1,-1]){
    const x=bounds.x+bounds.width*.5,y=bounds.y+bounds.height*.5;
    await phone.mouse.move(x,y);
    await phone.mouse.down();
    await phone.mouse.move(x+sign*33,y);
    await wait(700);
    await phone.mouse.up();
    if(distance(await phone.evaluate(()=>realtime.state.me),start)>.12)break;
  }
  const touch=await phone.evaluate(()=>({x:realtime.state.me.x,z:realtime.state.me.z,
    scroll:[scrollX,scrollY],quality:realtime.stats.quality}));
  assert.ok(distance(touch,start)>.12);
  assert.deepEqual(touch.scroll,[0,0]);
  report.emulatedMobile=touch;
  await frame(phone,'live-vault-touch-emulation');
  assert.deepEqual(report.browserErrors,[]);
  console.log(JSON.stringify(report));
}finally{
  await context?.close();
  await browser?.close();
  await writeFile(resolve(out,'playtest.json'),JSON.stringify(report,null,2));
  clearInterval(heartbeat);
  await new Promise(done=>server.close(done));
}

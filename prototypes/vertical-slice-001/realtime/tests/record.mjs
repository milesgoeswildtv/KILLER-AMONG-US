import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeServer, FAST } from '../server/http.js';
import { ROSTER } from '../server/match.js';
import { blocked, EXITS, GENERATORS, GATES, HATCHES, LOOT, PANEL, ROOMS, SEARCH, TERMINAL, distance, point } from '../shared/world.js';
import { route, surveyWorld } from './navigation.mjs';

const out=process.env.REALTIME_CAPTURE||'/tmp/lockdown-v04-capture';
mkdirSync(join(out,'frames'),{recursive:true});mkdirSync(join(out,'screens'),{recursive:true});
const scenario=process.env.REALTIME_SEQUENCE;
const immersion=scenario==='immersion';
const server=makeServer({fast:true,rules:{...FAST,grace:260,natural:520,absolute:720,
  ...(scenario==='encounter'?{trapArm:1.3,trapCooldown:2.8}:scenario==='flash'?{loot:{flashlight:54}}:{})}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const root='http://127.0.0.1:'+server.address().port+'/realtime/';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const transport=[];
const api=async(path,body,token)=>{
  const began=performance.now();
  const r=await fetch(root+'api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  const contents=await r.text();
  if(path==='sync')transport.push({ms:performance.now()-began,bytes:Buffer.byteLength(contents)});
  const result=JSON.parse(contents);
  if(!r.ok)throw Error(result.error);
  return result;
};
const host=await api('create',{});
const clients=[host,...await Promise.all(Array.from({length:5},()=>api('join',{code:host.state.code})))];
const sync=async(c,command,input)=>{
  const result=await api('sync',{matchId:c.state.matchId,command,input},c.token);
  c.state=result.state;
  return result.notice;
};
for(const [i,c] of clients.entries()){
  await sync(c,{act:'choose',character:ROSTER[i].id});
  await sync(c,{act:'ready',ready:true});
  c.seq=0;c.control={x:0,z:0,yaw:0,aim:null,sprint:false};c.order=null;
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',
  args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']});
const page=await browser.newPage({viewport:{width:1024,height:576},deviceScaleFactor:1});
await page.addInitScript(token=>sessionStorage.setItem('lockdown-realtime-seat-v1',token),host.token);
const frames=[],clips=[],errors=[];
let current=null,interval,inputBus;
const cdp=await page.context().newCDPSession(page);
cdp.on('Page.screencastFrame',e=>{
  void cdp.send('Page.screencastFrameAck',{sessionId:e.sessionId}).catch(()=>{});
  if(current===null)return;
  const name=String(frames.length).padStart(6,'0')+'.jpg';
  frames.push({name,time:Date.now()/1000,clip:current});
  writeFileSync(join(out,'frames',name),Buffer.from(e.data,'base64'));
});
page.on('pageerror',e=>errors.push(e.message));
const me=c=>c.state.me;
const allPower=Object.keys(GENERATORS);
const casinoOnly=process.env.REALTIME_SEQUENCE==='casino';
const tourOnly=['tour','flash'].includes(scenario);
const finishOnly=process.env.REALTIME_SEQUENCE==='finish';
const fireOnly=scenario==='fire';
const encounterOnly=scenario==='encounter';
function update(c,target,sprint=true){
  const p=me(c),d=distance(p,target),x=(target.x-p.x)/Math.max(.001,d),z=(target.z-p.z)/Math.max(.001,d);
  c.control={x:x*Math.min(1,d*3.5),z:-z*Math.min(1,d*3.5),sprint:sprint&&d>1.2,aim:null,yaw:0};
}
function halt(c){c.control={x:0,z:0,yaw:0,aim:null,sprint:false};}
function clear(world,a,b){
  const steps=Math.ceil(distance(a,b)/.13);
  let prev=a;
  for(let i=1;i<=steps;i++){
    const p=point(a.x+(b.x-a.x)*i/steps,a.z+(b.z-a.z)*i/steps,a.floor);
    if(blocked(world,prev,p.x,prev.z)||blocked(world,{...prev,x:p.x},p.x,p.z))return false;
    prev=p;
  }
  return true;
}
async function drive(c,dest,range=.52){
  let p=me(c);
  if(!Number.isFinite(p?.x)||distance(p,dest)<=range)return;
  const power=allPower.filter(id=>c.state.generators[id].online);
  const world=surveyWorld({power,closed:c.state.gates?.filter(g=>g.state!=='open').map(g=>g.id),outcome:c.state.outcome,contracted:c.state.contracted});
  const path=route(world,p,dest,Math.max(.38,range*.78))?.path;
  if(!path?.length)throw Error('No route to '+JSON.stringify(dest)+' from '+JSON.stringify({x:p.x,z:p.z,floor:p.floor}));
  for(let begin=0;begin<path.length;){
    p=me(c);
    let end=begin;
    while(end+1<path.length&&clear(world,p,path[end+1]))end++;
    const target=path[end], tolerance=end===path.length-1?.27:.15;
    const deadline=Date.now()+6500+distance(p,target)*750;
    while(Number.isFinite(me(c)?.x)&&distance(me(c),target)>tolerance&&Date.now()<deadline){
      update(c,target,end===path.length-1||distance(me(c),target)>1.7);
      await delay(88);
    }
    if(!Number.isFinite(me(c)?.x)){halt(c);return;}
    if(distance(me(c),target)>tolerance+.1){halt(c);throw Error('Route stood still at '+JSON.stringify({x:me(c).x,z:me(c).z,target}));}
    begin=end+1;
  }
  halt(c);await delay(180);
}
async function order(c,command){
  if(c.order)throw Error('Overlapping commands');
  return new Promise((resolve,reject)=>{c.order={command,resolve,reject};});
}
async function until(fn,timeout=7500){
  const end=Date.now()+timeout;
  while(Date.now()<end){if(fn())return;await delay(100);}
  throw Error('Timed out on '+fn);
}
async function clip(title,fn,duration=0){
  current=clips.length;
  const id=current;
  clips.push({id,title,start:Date.now()/1000});
  console.log(title);
  try{await fn();if(duration)await delay(duration);}
  finally{clips[id].end=Date.now()/1000;current=null;}
}
const shot=name=>page.screenshot({path:join(out,'screens',name+'.jpg'),quality:90,timeout:15000});
const interact=(c,kind,id,mode)=>order(c,{act:'interact',kind,id,mode});
try{
  await sync(host,{act:'start'});
  for(const c of clients.slice(1))await sync(c);
  await page.goto(root+'?dev=1');
  await page.waitForFunction(()=>window.realtime?.state?.phase==='active'&&realtime.stats.calls>0,null,{timeout:22000});
  for(const c of clients)await sync(c);
  await page.route('**/api/sync',async request=>{
    const body=request.request().postDataJSON();
    const pending=host.order;host.order=null;
    if(body.input)body.input={...body.input,...host.control};
    if(pending)body.command=pending.command;
    try{
      const response=await request.fetch({postData:JSON.stringify(body)});
      const result=await response.json();
      if(result.state)host.state=result.state;
      if(pending)result.notice?pending.reject(Error(result.notice)):pending.resolve();
      await request.fulfill({response});
    }catch(error){pending?.reject(error);await request.abort().catch(()=>{});}
  });
  interval=setInterval(()=>{
    for(const c of clients.slice(1)){
      if(c.busy)continue;
      c.busy=true;
      const pending=c.order;c.order=null;
      sync(c,pending?.command,{...c.control,seq:++c.seq}).then(notice=>{
        if(pending)notice?pending.reject(Error(notice)):pending.resolve();
      }).catch(e=>pending?.reject(e)).finally(()=>{c.busy=false;});
    }
  },86);
  if(!immersion)await cdp.send('Page.startScreencast',{format:'jpeg',quality:81,maxWidth:1024,maxHeight:576,everyNthFrame:1});
  const generatorCrew=clients.slice(1,5);
  const genJobs=generatorCrew.map(async(c,i)=>{
    const id=allPower[i];if(id==='SW'&&!casinoOnly&&!tourOnly&&!finishOnly&&!encounterOnly)return;await drive(c,GENERATORS[id],1.6);await interact(c,'repair',id);
    await until(()=>c.state.generators[id].online);
  });
  void Promise.allSettled(genJobs).then(report=>console.log('Generator crew:',report.map(r=>r.reason?.message??r.status)));
  if(immersion){
    await page.mouse.click(512,290);
    await page.waitForFunction(()=>realtime.report().audio.context==='running');
    const box=LOOT.find(p=>p.room==='workshop'&&p.id.endsWith(':3'));
    await drive(host,point(11.75,46.75),.50);
    const comparisons=[];
    for(const factor of [1,1.25,1.5,1.75,2]){
      const applied=await page.evaluate(value=>realtime.setFraming(value),factor);
      if(applied!==factor)throw Error('Build with VITE_LOCKDOWN_CAMERA_LAB=1 before capturing.');
      await delay(1400);
      const file='camera-'+Math.round((factor-1)*100);
      await shot(file);
      comparisons.push({file,report:await page.evaluate(()=>realtime.report())});
    }
    await page.evaluate(()=>realtime.setFraming(1.5));
    await drive(host,box,1.17);
    await delay(1200);
    await page.evaluate(()=>{
      const stream=realtime.capture(24);
      if(!stream?.getAudioTracks().length)throw Error('In-game audio stream is missing.');
      const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8,opus',videoBitsPerSecond:3500000});
      const chunks=[];
      recorder.ondataavailable=event=>chunks.push(event.data);
      window.finishImmersionCapture=()=>new Promise(resolve=>{
        recorder.onstop=()=>{
          stream.getVideoTracks().forEach(track=>track.stop());
          realtime.stopCapture();
          const reader=new FileReader();
          reader.onload=()=>resolve(reader.result.slice(reader.result.indexOf(';base64,')+8));
          reader.readAsDataURL(new Blob(chunks,{type:recorder.mimeType}));
        };
        recorder.stop();
      });
      recorder.start(500);
    });
    await clip('Workshop ignition',async()=>{
      await order(host,{act:'ability',id:box.id});
      await until(()=>host.state.loot.find(v=>v.id===box.id)?.burn);
    },3200);
    await clip('Restore the Workshop generator',async()=>{
      await drive(host,GENERATORS.SW,1.4);
      await interact(host,'repair','SW');
      await until(()=>host.state.generators.SW.online);
    },3200);
    await Promise.all(genJobs);
    const killer=clients.find(c=>me(c).role==='Killer');
    const voters=clients.filter(c=>c!==host&&me(c).role==='Survivor').slice(0,3);
    const gathering=Promise.allSettled(voters.map(c=>drive(c,TERMINAL,1.10)));
    const hatch=HATCHES.find(h=>h.id==='workshop');
    await clip('Enter the Underbelly',async()=>{
      await drive(host,point(hatch.x,hatch.z),1.1);
      await interact(host,'hatch',hatch.id);
      await until(()=>me(host).floor==='B1');
      await drive(host,point(20,39,'B1'),.51);
    },3000);
    const gate=GATES.find(g=>g.id==='west-rail');
    await clip('Underbelly gate motor',async()=>{
      await drive(host,point(gate.x,gate.z+1.14,'B1'),.48);
      await interact(host,'gate',gate.id);
      await until(()=>host.state.gates.find(g=>g.id===gate.id)?.state==='closed');
    },1800);
    const ready=await gathering;
    if(ready.every(result=>result.status==='fulfilled')){
      await clip('Survivor Lockdown',async()=>{
        await Promise.all(voters.map(c=>order(c,{act:'submit',suspect:me(killer).character})));
        await until(()=>host.state.outcome==='survivor');
      },3700);
    }
    const data=await page.evaluate(()=>window.finishImmersionCapture());
    const recording=Buffer.from(data,'base64');
    if(recording.length<1000)throw Error('The gameplay capture contains insufficient audio and video data.');
    writeFileSync(join(out,'immersion.webm'),recording);
    const report=await page.evaluate(()=>realtime.report());
    writeFileSync(join(out,'immersion.json'),JSON.stringify({comparisons,report,clips},null,2));
  }else if(encounterOnly){
    await Promise.all(genJobs);
    const killer=clients.find(c=>me(c).role==='Killer');
    const crew=clients.filter(c=>me(c).role==='Survivor'&&c!==host);
    const [victim,rescuer]=crew;
    const front=point(34.5,32.5),trapPad=point(32.0,31.5),aid=point(34,34);
    await Promise.all([host===killer?Promise.resolve():drive(host,front,.56),drive(killer,trapPad,.52),drive(victim,aid,.57),drive(rescuer,point(34.5,34),.56)]);
    async function trip(){
      await drive(victim,aid,.58);
      killer.control={...killer.control,aim:Math.PI/2};
      await delay(220);
      await order(killer,{act:'trap',trap:'damage'});
      const device=killer.state.traps.at(-1);
      await until(()=>killer.state.traps.at(-1)?.armed||!killer.state.traps.some(t=>t.id===device.id));
      if(!killer.state.traps.some(t=>t.id===device.id))return;
      await drive(victim,point(device.x,device.z),.42);
      await until(()=>!killer.state.traps.some(t=>t.id===device.id));
    }
    await clip('THE KILLER SETS A TRAP',trip,650);
    await until(()=>!me(killer).cooldowns.trap||me(killer).cooldowns.trap<killer.state.now);
    await trip();
    await drive(rescuer,point(me(victim).x+.25,me(victim).z+.82),.6);
    await clip('FIELD REVIVAL  /  HELP A DOWNED TEAMMATE',async()=>{
      await order(rescuer,{act:'revive',id:me(victim).id});
      await delay(650);await shot('14-field-revival');await until(()=>me(victim).hp===1);
    },550);
    const voters=clients.filter(c=>me(c).role==='Survivor').slice(0,3);
    await Promise.all(voters.map(c=>drive(c,TERMINAL,1.1)));
    await Promise.all(voters.map(c=>order(c,{act:'submit',suspect:me(killer).character})));
    await until(()=>host.state.outcome==='survivor');
    await Promise.all([host===killer?Promise.resolve():drive(host,front,.56),drive(killer,trapPad,.55),drive(victim,point(35.6,31.5),.52)]);
    const a=me(killer),b=me(victim);
    killer.control={...killer.control,aim:Math.atan2(b.x-a.x,b.z-a.z)};
    await delay(220);
    await clip('DIRECTIONAL ATTACK  /  LOCKDOWN',async()=>{
      await order(killer,{act:'attack'});await delay(650);await shot('15-directional-attack');
      await until(()=>me(victim).health==='DOWN');
    },750);
  }else if(tourOnly){
    await Promise.all(genJobs);
    let flashlight=false;
    for(const id of scenario==='flash'?['vault','control']:['vault','control','high','kitchen','back']){
      const room=ROOMS.find(r=>r.id===id),bounds=room.rect;
      const target=id==='control'?PANEL:point(bounds.x1+(bounds.x2-bounds.x1)*.49,bounds.z1+(bounds.z2-bounds.z1)*.63);
      const entry=id==='control'?target:point(target.x,target.z+1.15);
      await drive(host,entry,1.04);
      await clip(scenario==='flash'&&id==='control'?'BLACKOUT  /  DIRECTIONAL FLASHLIGHT':room.name.toUpperCase(),async()=>{
        const switchMode=id==='control';
        if(switchMode){await interact(host,'switch','electric');await until(()=>host.state.lighting===3);}
        if(flashlight&&switchMode){await order(host,{act:'flash'});}
        if(!switchMode)await drive(host,target,.52);
        await shot('tour-'+id);
        if(switchMode){
          await delay(1200);
          if(flashlight)await order(host,{act:'flash'});
          await interact(host,'switch','electric');await until(()=>host.state.lighting===0);
        }
      },1100);
      if(id==='vault'&&!flashlight){
        for(const box of LOOT.filter(v=>v.room==='vault')){
          await drive(host,box,1.15);
          await interact(host,'loot',box.id);
          await until(()=>!me(host).action);
          const item=host.state.items.find(v=>v.type==='flashlight'&&distance(v,box)<.24);
          if(item){await order(host,{act:'pickup',id:item.id});flashlight=true;break;}
        }
      }
    }
  }else if(casinoOnly||finishOnly){
    await Promise.all(genJobs);
    const pads=[point(36,31),point(35,32),point(35.5,32),point(34,31.5),point(34.5,32.5),point(35.5,33)];
    await Promise.all(clients.map((c,i)=>drive(c,pads[i],.49)));
    if(!finishOnly){
    await clip('SHARED MATCH  /  SIX CONNECTED PLAYERS',async()=>{
      const samples=[];
      const durations=await page.evaluate(async ()=>{
        const samples=[];let at=performance.now();
        for(let i=0;i<100;i++)await new Promise(resolve=>requestAnimationFrame(now=>{
          if(now>at)samples.push(now-at);
          at=now;resolve();
        }));
        return samples;
      });
      samples.push(await page.evaluate(()=>realtime.stats));
      await writeFileSync(join(out,'six-client-render.json'),JSON.stringify({samples,durations},null,2));
      await shot('10-casino-crew');
    });
    const killer=clients.find(c=>me(c).role==='Killer');
    const voters=clients.filter(c=>me(c).role==='Survivor').slice(0,3);
    await Promise.all(voters.map(c=>drive(c,TERMINAL,1.14)));
    await clip('SURVIVOR LØCKDØWN  /  KILLER REVEALED',async()=>{
      await Promise.all(voters.map(c=>order(c,{act:'submit',suspect:me(killer).character})));
      await until(()=>host.state.outcome==='survivor');await delay(250);await shot('12-survivor-lockdown');
    },1850);
    await Promise.all(clients.map((c,i)=>drive(c,pads[i],.51)));
    }
    const crew=clients.filter(c=>me(c).role==='Survivor');
    const contributors=crew.slice(0,3);
    const extractionPads=[point(35,32),point(35.5,32),point(34,31)];
    await Promise.all(contributors.map((c,i)=>drive(c,extractionPads[i],.52)));
    await clip('CASINO FLOOR  /  OPEN ESCAPE A',async()=>{
      for(const c of contributors)await interact(c,'extract','A');
      await delay(450);await shot('11-extraction');await until(()=>host.state.exits?.A.open||!host.state.me?.inventory,9500);
      await Promise.all(crew.map(c=>drive(c,EXITS.A,.55)));
    },1100);
    await until(()=>host.state.phase==='finished');
    await clip('MATCH CONCLUDED',()=>shot('13-results'),1500);
  }else{
  const workshopCase=LOOT.find(p=>p.room==='workshop'&&p.id.endsWith(':3'));
  await drive(host,workshopCase,1.17);
  await clip('THE WORKSHOP  /  SAMOXIC',async()=>{
    await order(host,{act:'ability',id:workshopCase.id});
    await until(()=>host.state.loot.find(v=>v.id===workshopCase.id)?.burn);
    await delay(980);await shot('04-workshop-ignition');
  },900);
  if(!fireOnly){
  for(const id of allPower){
    if(host.state.generators[id].online)continue;
    await drive(host,GENERATORS[id],1.48);
    await clip('RESTORE THE CIRCUITS',async()=>{
      if(!host.state.generators[id].online)await interact(host,'repair',id).catch(e=>{if(!host.state.generators[id].online)throw e;});
      await until(()=>host.state.generators[id].online);
      await shot('05-generator');
    },450);
  }
  const hatch=HATCHES.find(h=>h.id==='workshop');
  const center=EXITS.A;
  const participants=clients.filter(c=>me(c).role==='Survivor');
  const slot=participants.filter(c=>c!==host).slice(0,2);
  const staging=[point(35,32),point(35.5,32),point(34,31.5),point(34.5,32.5),point(35.5,33)];
  const gather=clients.filter(c=>c!==host).map((c,i)=>drive(c,staging[i],.40));
  void Promise.allSettled(gather).then(result=>console.log('Casino crew:',result.map(r=>r.reason?.message??r.status)));
  await drive(host,point(hatch.x,hatch.z),1.13);
  await clip('THE UNDERBELLY  /  SERVICE ACCESS',async()=>{
    await interact(host,'hatch',hatch.id);
    await until(()=>me(host).floor==='B1');
    await delay(450);await shot('06-underbelly');
    await drive(host,point(20,40,'B1'),.5);
  });
  const gate=GATES.find(g=>g.id==='west-rail');
  const far=point(gate.x,gate.z+1.14,'B1');
  await drive(host,far,.45);
  await clip('MECHANICAL SECURITY  /  GATE CONTROL',async()=>{
    await interact(host,'gate',gate.id);
    await until(()=>host.state.gates.find(x=>x.id===gate.id)?.state==='closed');
    await shot('07-closed-gate');
    await interact(host,'gate',gate.id);
    await until(()=>host.state.gates.find(x=>x.id===gate.id)?.state==='open');
  },400);
  const westHatch=HATCHES.find(h=>h.id==='west');
  await drive(host,point(westHatch.x,westHatch.z,'B1'),1.14);
  await interact(host,'hatch',westHatch.id);await until(()=>me(host).floor==='L0');
  const options=SEARCH.filter(t=>t.room==='after');
  await drive(host,options[1],1.17);
  await clip('AFTERHOURS  /  SEARCH FOR INTELLIGENCE',async()=>{
    await interact(host,'clue',options[1].id);
    await delay(1000);await shot('08-intelligence');
    await until(()=>!me(host).action);
  },300);
  await drive(host,TERMINAL,1.25);
  await clip('BACK OFFICE  /  CONFIDENTIAL IDENTIFICATION',async()=>{
    await page.keyboard.press('e');
    await page.locator('#panel-title').waitFor({state:'visible',timeout:4500});
    await shot('09-identification');
    await page.keyboard.press('Escape');
  },380);
  await drive(host,point(36,31),.5);
  await Promise.allSettled(gather);
  const stack=[point(35,32),point(35.5,32)];
  for(const [i,c] of slot.entries())if(distance(me(c),center)>1.55)await drive(c,stack[i],.47);
  await clip('SIX CONNECTED  /  CASINO FLOOR',async()=>{
    const report=[];
    for(let i=0;i<8;i++){
      report.push(await page.evaluate(()=>realtime.stats));
      await delay(300);
    }
    await writeFileSync(join(out,'six-client-render.json'),JSON.stringify(report,null,2));
    await shot('10-casino-crew');
  });
  await clip('CASINO FLOOR  /  OPEN ESCAPE A',async()=>{
    for(const c of slot)if(distance(me(c),center)<1.65)await interact(c,'extract','A').catch(e=>console.log(e.message));
    if(me(host).role==='Survivor')await interact(host,'extract','A').catch(e=>console.log(e.message));
    await until(()=>host.state.exits.A.open,9000);
    await shot('11-extraction');
    if(me(host).role==='Survivor')await drive(host,center,.6);
  },850);
  }
  }
}catch(error){console.error(error);errors.push(error.message);process.exitCode=1;}
finally{
  current=null;
  clearInterval(interval);
  await cdp.send('Page.stopScreencast').catch(()=>{});
  await writeFileSync(join(out,'capture.json'),JSON.stringify({frames,clips,errors,clients:6},null,2));
  await writeFileSync(join(out,'transport.json'),JSON.stringify(transport,null,2));
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}

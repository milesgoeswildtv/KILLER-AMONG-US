import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const reference=process.argv[2];
const output=process.argv[3];
const baseline=await import(pathToFileURL(resolve(reference,'realtime/shared/world.js')));
const current=await import('../shared/world.js');
const baselineMatch=await import(pathToFileURL(resolve(reference,'realtime/server/match.js')));
const baselineView=await import(pathToFileURL(resolve(reference,'realtime/server/view.js')));
const currentMatch=await import('../server/match.js');
const currentView=await import('../server/view.js');
const { RULES }=await import('../shared/config.js');

let randomState=8877;
function random(){
  randomState=(Math.imul(randomState,1664525)+1013904223)>>>0;
  return randomState/2**32;
}
const floorPool=['L0','B1','L0','L0'];
const inputs=Array.from({length:24000},(_,i)=>{
  const floor=floorPool[i%4],x=random()*70-2,z=random()*65-2;
  const angle=random()*Math.PI*2,len=random()*18;
  return {p:{floor,x,z},q:{floor,x:x+Math.sin(angle)*len,z:z+Math.cos(angle)*len},mx:x+(random()-.5)*2.8,mz:z+(random()-.5)*2.8};
});
function world(i){
  return {rules:RULES,outcome:i%5?'survivor':'killer',contracted:i%3===0,
    generators:Object.fromEntries(Object.keys(current.GENERATORS).map((id,k)=>[id,{progress:(i+k)%3?RULES.repair:0}])),
    gates:Object.fromEntries(current.GATES.map((g,k)=>[g.id,{state:(i+k)%3?'open':'closed'}])),
  };
}
const states=Array.from({length:12},(_,i)=>world(i));
for(const [i,{p,q,mx,mz}] of inputs.entries()){
  const s=states[i%states.length];
  assert.equal(current.blocked(s,p,mx,mz),baseline.blocked(s,p,mx,mz),`collision at ${i}`);
  assert.equal(current.lineClear(s,p,q),baseline.lineClear(s,p,q),`sight at ${i}`);
}
function micro(api,key){
  let total=0;
  const began=performance.now();
  for(let repeat=0;repeat<16;repeat++)for(const [i,{p,q,mx,mz}] of inputs.entries()){
    const s=states[i%states.length];
    total+=key==='blocked'?api.blocked(s,p,mx,mz):api.lineClear(s,p,q);
  }
  return {ms:performance.now()-began,total,calls:inputs.length*16};
}
function summary(samples){
  samples.sort((a,b)=>a-b);
  return {samples:samples.length,mean:samples.reduce((sum,value)=>sum+value,0)/samples.length,
    p95:samples[Math.ceil(samples.length*.95)-1],max:samples.at(-1)};
}
function matchRun(engine,project){
  let n=0;
  const pseudo=max=>((n=(Math.imul(n,1664525)+1013904223)>>>0)%max);
  const ids=Array.from({length:6},(_,i)=>({subject:'s'+i,name:'Perf '+i}));
  const match=engine.createRealtime('SOAK',ids[0],0,RULES);
  for(const id of ids.slice(1))engine.addSeat(match,id);
  const players=ids.map(id=>engine.seat(match,id.subject));
  for(const [i,player] of players.entries()){
    player.seenAt=0;
    engine.lobbyCommand(match,player,{act:'choose',character:engine.ROSTER[i].id});
    engine.lobbyCommand(match,player,{act:'ready',ready:true});
  }
  engine.lobbyCommand(match,players[0],{act:'start'},pseudo);
  const steps=[],projections=[],encoded=[];
  const tickCount=Math.ceil((RULES.absolute+10)/RULES.step);
  const began=performance.now();
  for(let i=1;i<=tickCount;i++){
    const at=i*RULES.step;
    for(const [j,player] of players.entries()){
      player.seenAt=at;
      if(i%2===0)engine.input(match,player,{seq:i,x:Math.cos(i*.022+j),z:Math.sin(i*.013-j),yaw:.48,aim:null,sprint:j%2===0});
    }
    let start=performance.now();
    engine.tick(match,at,RULES.step);
    steps.push(performance.now()-start);
    if(i%2===0){
      start=performance.now();
      const views=players.map(p=>project.view(match,p));
      projections.push(performance.now()-start);
      start=performance.now();
      const bytes=views.reduce((total,view)=>total+Buffer.byteLength(JSON.stringify(view)),0);
      encoded.push({time:performance.now()-start,bytes});
    }
    if(match.phase==='finished')break;
  }
  return {virtualSessionSeconds:match.endedAt-match.startedAt,phase:match.phase,outcome:match.outcome,players:players.length,
    wallClockMs:performance.now()-began,tick:summary(steps),projectionSix:summary(projections),
    serializationSix:summary(encoded.map(x=>x.time)),snapshotBytesEach:encoded.reduce((sum,v)=>sum+v.bytes,0)/(6*encoded.length)};
}
const data={equivalence:{collision:inputs.length,lineOfSight:inputs.length},micro:{},soak:{}};
for(const key of ['blocked','lineClear']){
  micro(baseline,key);micro(current,key);
  data.micro[key]={baseline:micro(baseline,key),optimized:micro(current,key)};
}
data.soak.baseline=matchRun(baselineMatch,baselineView);
data.soak.optimized=matchRun(currentMatch,currentView);
assert.equal(data.soak.optimized.phase,'finished');
assert.equal(data.soak.optimized.virtualSessionSeconds,RULES.absolute);
await writeFile(output,JSON.stringify(data,null,2));
console.log(JSON.stringify(data,null,2));

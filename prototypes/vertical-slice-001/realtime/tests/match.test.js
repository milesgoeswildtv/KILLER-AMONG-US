import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RULES } from '../shared/config.js';
import { EXITS, GATES, HATCHES, LOOT, RECOVERY, SEARCH, GENERATORS, TERMINAL, blocked, distance, lineClear, point, roomAt, roomOpen } from '../shared/world.js';
import { ROSTER, addSeat, command, createRealtime, damage, input, lobbyCommand, seat, status, tick } from '../server/match.js';
import { view } from '../server/view.js';
import { makeServer } from '../server/http.js';

const rules={...RULES,repair:.8,extraction:1,intelligence:.28,lootSearch:.3,identify:.28,
  healthPack:.3,fieldRevive:.36,firstDown:1.2,secondDown:.7,recoveryLock:.4,recoveryWindow:2,
  secondaryRevive:.7,natural:200,absolute:300,grace:20,transition:.3,gate:.35,override:.4,
  trapArm:.35,trapCooldown:.55,trapDetection:.3,trapDisarm:.3,attackTelegraph:.5,sabotage:.36,reconnect:15};
const use=(s,p,kind,id,mode)=>command(s,p,{act:'interact',kind,id,mode});
const put=(p,t)=>{Object.assign(p,point(t.x,t.z,t.floor));p.input={x:0,z:0,yaw:0,aim:null,sprint:false};};
const step=(s,n)=>{
  const frames=Math.ceil(n/s.rules.step);
  for(let i=0;i<frames;i++){
    const now=s.now+s.rules.step;
    for(const p of s.players)p.seenAt=now;
    tick(s,now);
  }
};
function fixture(overrides={},random=()=>0){
  const s=createRealtime('TEST',{subject:'p0',name:'Test 0'},0,{...rules,...overrides});
  s.players[0].seenAt=s.now;
  for(let i=1;i<6;i++)addSeat(s,{subject:'p'+i,name:'Test '+i});
  s.players.forEach((p,i)=>{
    lobbyCommand(s,p,{act:'choose',character:ROSTER[i].id});
    lobbyCommand(s,p,{act:'ready',ready:true});
  });
  lobbyCommand(s,s.players[0],{act:'start'},random);
  for(const p of s.players)assert.equal(view(s,p).role,p.role);
  step(s,3.05);
  return {s,k:s.players.find(p=>p.role==='Killer'),ss:s.players.filter(p=>p.role==='Survivor')};
}
function repair(s,id,players){
  for(const p of players){put(p,GENERATORS[id]);use(s,p,'repair',id);}
  step(s,s.rules.repair/players.length+.06);
  assert.equal(s.generators[id].progress,s.rules.repair,id);
}
function networkPower(s,players){
  for(const id of Object.keys(GENERATORS))repair(s,id,players);
}
function vote(s,p,suspect){
  put(p,TERMINAL);
  command(s,p,{act:'submit',suspect});
  step(s,s.rules.identify+.05);
  assert.match(p.messages.at(-1).text,/SUBMISSION RECEIVED/);
}
function down(s,p){while(p.hp>0)damage(s,p,'Test injury');}

test('six distinct valid spawns and private role, input sequence and diagonal parity',()=>{
  const {s,ss}=fixture();
  assert.equal(ROSTER.length,12);
  assert.equal(s.players.length,6);
  assert.equal(s.players.filter(p=>p.role==='Killer').length,1);
  assert.equal(new Set(s.players.map(p=>p.character)).size,6);
  assert.equal(new Set(s.players.map(p=>p.x+','+p.z)).size,6);
  for(const p of s.players){
    assert.equal(p.floor,'L0');assert.equal(blocked(s,p,p.x,p.z),false);
    assert.ok(roomOpen(s,roomAt(p.floor,p.x,p.z)));
    assert.equal(view(s,p).revealed,null);
    assert.ok(view(s,p).actors.every(other=>!Object.hasOwn(other,'role')));
  }
  const [p,q]=ss;
  put(p,point(32,30));put(q,point(32,30));
  const valid={seq:1,x:.8,z:.8,yaw:0,sprint:false,aim:null};
  assert.equal(input(s,p,{...valid,x:2}),false);
  assert.equal(input(s,p,valid),true);
  assert.equal(input(s,p,valid),false);
  assert.equal(input(s,q,{...valid,x:1,z:0}),true);
  step(s,.2);
  assert.ok(Math.abs(distance(p,point(32,30))-distance(q,point(32,30)))<.0001);
});

test('cooperative repair, interrupted progress, abandonment, sabotage and cardinal protection',()=>{
  const {s,k,ss:[p,q,r]}=fixture();
  put(p,GENERATORS.NW);put(q,GENERATORS.NW);
  use(s,p,'repair','NW');step(s,.23);
  const progress=s.generators.NW.progress;
  assert.ok(progress>0&&progress<s.rules.repair);
  command(s,p,{act:'cancel'});put(p,point(20,10));step(s,.12);
  assert.equal(s.generators.NW.progress,progress);
  put(q,point(20,10));step(s,.08);
  assert.equal(s.generators.NW.progress,0);
  repair(s,'NW',[q,r]);put(k,GENERATORS.NW);
  command(s,k,{act:'sabotage',id:'NW'});step(s,s.rules.sabotage+.07);
  assert.equal(s.generators.NW.sabotaged,true);
  repair(s,'NW',[q]);repair(s,'NE',[q,r]);
  assert.equal(view(s,p).circuits.control,true);
  assert.equal(view(s,p).circuits.after,false);
  assert.equal(view(s,p).generators.NW.protected,true);
  assert.throws(()=>command(s,k,{act:'sabotage',id:'NW'}),/unavailable/);
});

test('A · Early Escape A opens through shared work, incomplete progress resets and escape finishes match',()=>{
  const {s,k,ss}=fixture();
  put(ss[0],EXITS.A);assert.throws(()=>use(s,ss[0],'extract','A'),/unavailable/);
  networkPower(s,ss.slice(0,2));
  put(k,EXITS.A);put(ss[0],EXITS.A);
  use(s,ss[0],'extract','A');step(s,.3);
  assert.ok(s.exits.A.progress>0);
  put(ss[0],point(32,23));step(s,.1);assert.equal(s.exits.A.progress,0);
  const edge={...EXITS.A,z:EXITS.A.z-1.2};
  for(const p of ss.slice(0,3)){put(p,edge);use(s,p,'extract','A');}
  step(s,.44);assert.ok(s.exits.A.open);assert.equal(s.outcome,null);
  for(const p of ss){put(p,EXITS.A);step(s,.04);assert.equal(p.health,'ESCAPED');}
  assert.equal(s.phase,'finished');assert.equal(view(s,k).results.length,6);
  lobbyCommand(s,s.players[0],{act:'return'});assert.equal(s.phase,'lobby');
});

test('B · complementary clues are local, submissions confidential and Escape B opens',()=>{
  const {s,k,ss}=fixture();
  networkPower(s,ss.slice(0,2));
  for(const room of ['after','kitchen']){
    const record=s.intelligence[room], site=SEARCH.find(t=>t.room===room&&t.index===record.secret);
    assert.equal(record.candidates.length,3);
    put(ss[0],site);put(ss[1],site);put(k,site);
    use(s,ss[0],'clue',site.id);step(s,.35);
    assert.equal(view(s,ss[0]).me.intelligence.at(-1).room,room);
    assert.equal(view(s,k).me.intelligence.at(-1).room,room);
    assert.equal(view(s,ss[2]).me.intelligence.length,0);
    assert.throws(()=>use(s,ss[0],'clue',site.id),/unavailable/);
  }
  const [a,b]=ss[0].intelligence;
  assert.deepEqual(a.candidates.filter(id=>b.candidates.includes(id)),[k.character]);
  for(const p of ss.slice(0,3))vote(s,p,k.character);
  assert.equal(s.outcome,'survivor');
  assert.equal(view(s,ss[0]).revealed,k.id);
  assert.equal(view(s,ss[0]).exits.B.eligible,true);
  assert.equal(Object.hasOwn(view(s,ss[0]),'submissions'),false);
  for(const p of ss.slice(0,3)){put(p,EXITS.B);use(s,p,'extract','B');}
  step(s,.44);assert.equal(s.exits.B.open,true);
});

test('C · false submissions, proper majority safeguard and grace expiration',()=>{
  const {s,k,ss}=fixture();
  repair(s,'SW',ss.slice(0,2));repair(s,'SE',ss.slice(0,2));
  vote(s,k,k.character);
  vote(s,ss[0],ss[0].character);vote(s,ss[1],ss[0].character);
  assert.equal(s.outcome,null);
  assert.throws(()=>command(s,ss[0],{act:'submit',suspect:k.character}),/No valid/);
  vote(s,ss[2],ss[0].character);assert.equal(s.outcome,'killer');
  assert.equal(view(s,ss[0]).exits.B.eligible,false);
  const other=fixture({grace:1});networkPower(other.s,other.ss.slice(0,2));
  const powered=other.s.fullAt;step(other.s,1.05);
  assert.equal(other.s.fullAt,powered);assert.equal(other.s.outcome,'killer');
  assert.equal(other.s.contracted,true);
});

test('D · two permanent deaths unlock directional attacks against injured targets only',()=>{
  const {s,k,ss}=fixture();
  assert.throws(()=>command(s,k,{act:'attack'}),/Lockdown/);
  for(const p of ss.slice(0,2)){
    down(s,p);assert.equal(p.health,'DOWN');
    if(p===ss[0])assert.equal(s.outcome,null);
  }
  step(s,4.1);
  assert.equal(s.outcome,'killer');
  put(k,point(32,30));k.aim=Math.PI/2;
  put(ss[2],point(34.2,30));put(ss[3],point(35.2,30));put(ss[4],point(34.2,30,'B1'));
  damage(s,ss[3],'Fixture injury');damage(s,ss[4],'Fixture injury');
  command(s,k,{act:'attack'});step(s,.58);
  assert.equal(ss[2].hp,2);assert.equal(ss[3].health,'DOWN');assert.equal(ss[4].hp,1);
  assert.throws(()=>command(s,k,{act:'attack'}),/cooling down/);
});

test('E · field recovery preserves DOWN history, AFTERHOURS recovery uses the western circuit',()=>{
  const {s,ss:[p,q,r]}=fixture();
  put(p,point(32,30));put(q,point(32.6,30));
  down(s,p);command(s,q,{act:'revive',id:p.id});step(s,.44);
  assert.equal(p.hp,1);assert.equal(p.downs,1);
  down(s,p);assert.equal(p.downs,2);step(s,.8);assert.equal(p.health,'DEAD');
  down(s,r);step(s,1.3);assert.equal(r.health,'KNOCKED OUT');assert.equal(r.x,RECOVERY.x);
  step(s,.45);assert.equal(r.health,'REVIVABLE');
  put(q,RECOVERY);assert.throws(()=>command(s,q,{act:'revive',id:r.id}),/unavailable/);
  repair(s,'NW',[q]);repair(s,'SW',[q]);
  put(q,RECOVERY);command(s,q,{act:'revive',id:r.id});
  assert.equal(r.health,'REVIVING');step(s,.8);
  assert.equal(r.health,'INJURED');assert.equal(r.downs,1);assert.equal(r.lastChance,true);
});

test('F and H · natural Lockdown closes recovery, and absolute Lockout truncates escape allowance',()=>{
  const {s,ss:[p]}=fixture({natural:2.3,absolute:4,allowance:{survivor:5,killer:5}});
  down(s,p);step(s,1.3);assert.equal(p.health,'KNOCKED OUT');
  step(s,1.05);assert.equal(p.health,'DEAD');assert.equal(s.outcome,'killer');assert.equal(s.contracted,true);
  assert.ok(Math.abs(s.deadline-s.startedAt-4)<.001);
  step(s,1.75);assert.equal(s.phase,'finished');assert.ok(s.players.filter(p=>p.role==='Survivor').every(p=>p.health==='DEAD'));
});

test('G · floor isolation, circuit-locked hatches, mechanical gates and shutdown egress',()=>{
  const {s,ss:[p,q]}=fixture({natural:6});
  const hatch=HATCHES.find(h=>h.id==='vault');
  put(p,point(hatch.x,hatch.z));assert.throws(()=>use(s,p,'hatch','vault'),/unavailable/);
  repair(s,'NW',[p,q]);repair(s,'NE',[p,q]);
  put(p,point(hatch.x,hatch.z));put(q,point(hatch.x,hatch.z));
  use(s,p,'hatch','vault');step(s,.4);
  assert.equal(p.floor,'B1');assert.ok(!view(s,q).actors.some(a=>a.id===p.id));
  const gate=GATES[0];
  put(p,point(gate.x-.8,gate.z,'B1'));use(s,p,'gate',gate.id);
  assert.equal(s.gates[gate.id].state,'closing');step(s,.45);
  assert.equal(s.gates[gate.id].state,'closed');
  assert.equal(lineClear(s,p,point(gate.x+.8,gate.z,'B1')),false);
  use(s,p,'gate',gate.id,'override');assert.equal(s.gates[gate.id].state,'override');step(s,.9);
  assert.equal(s.gates[gate.id].state,'open');
  step(s,4);assert.equal(s.contracted,true);
  const e=HATCHES.find(h=>h.egress);
  put(p,point(e.x,e.z,'B1'));use(s,p,'hatch',e.id);step(s,.4);
  assert.equal(p.floor,'L0');assert.throws(()=>use(s,p,'hatch',e.id),/unavailable/);
});

test('traps are hidden, arm once, can be detected or disarmed, and respect role and floor',()=>{
  const {s,k,ss:[p,q]}=fixture();
  assert.throws(()=>command(s,p,{act:'trap',trap:'damage'}),/Killer/);
  put(k,point(32,27));k.aim=Math.PI/2;
  command(s,k,{act:'trap',trap:'damage'});const trap=s.traps[0];
  assert.equal(view(s,p).traps.length,0);
  put(q,point(trap.x,trap.z,'B1'));step(s,.45);assert.equal(q.hp,2);
  put(p,point(trap.x-1.2,trap.z));command(s,p,{act:'detect'});step(s,.38);
  assert.equal(view(s,p).traps[0].id,trap.id);
  command(s,p,{act:'disarm',id:trap.id});step(s,.4);assert.equal(s.traps.length,0);
  (k.aim=Math.PI/2);command(s,k,{act:'trap',trap:'pressure'});put(p,point(trap.x,trap.z));step(s,.4);
  assert.equal(s.traps.length,0);assert.equal(p.hp,2);assert.ok(p.status.CRIPPLED);
});

test('hidden loot stays private, searches and ownership atomic, tools and silence',()=>{
  const {s,k,ss:[p,q]}=fixture();
  const t=LOOT.find(t=>s.loot[t.id].item&&roomOpen(s,t.room));
  put(p,t);put(q,t);
  assert.equal(view(s,p).items.length,0);
  use(s,p,'loot',t.id);
  command(s,p,{act:'cancel'});step(s,.5);assert.equal(s.loot[t.id].searched,false);
  use(s,p,'loot',t.id);use(s,q,'loot',t.id);step(s,.4);
  assert.equal(s.items.length,1);
  const item=s.items[0].id;
  command(s,p,{act:'pickup',id:item});assert.throws(()=>command(s,q,{act:'pickup',id:item}),/unavailable/);
  command(s,p,{act:'transfer',slot:0,target:q.id});assert.equal(q.inventory[0].id,item);
  assert.ok(view(s,q).actors.every(a=>!Object.hasOwn(a,'inventory')));
  p.inventory.splice(0,4,{id:'hp',type:'healthPack'},{id:'tj',type:'tiltJuice'},{id:'fl',type:'flashlight'},{id:'walkP',type:'walkie'});
  k.inventory[0]={id:'walkK',type:'walkie'};
  damage(s,p,'Test injury');command(s,p,{act:'use',slot:0});step(s,.39);assert.equal(p.hp,2);
  p.stamina=22;command(s,p,{act:'use',slot:1});assert.equal(p.stamina,s.rules.stamina);
  command(s,p,{act:'flash'});assert.equal(view(s,p).me.flash,true);
  status(s,p,'BLINDED',k);assert.equal(view(s,p).me.flash,false);
  command(s,k,{act:'walkie',text:'Check west'});assert.match(p.messages.at(-1).text,/Check west/);
  status(s,p,'SILENCED',k);assert.throws(()=>command(s,p,{act:'walkie',text:'Reply'}),/Walkie/);
});

test('J · six independent HTTP sessions play concurrently, reconnect and retain private role',async()=>{
  const service=makeServer({rules});
  await new Promise(resolve=>service.listen(0,'127.0.0.1',resolve));
  const root='http://127.0.0.1:'+service.address().port+'/realtime/api/';
  const post=async(path,data,token)=>{
    const r=await fetch(root+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
    return {status:r.status,...await r.json()};
  };
  try{
    const host=await post('create',{name:'Host'});
    const guests=await Promise.all(Array.from({length:5},(_,i)=>post('join',{name:'Guest '+i,code:host.state.code})));
    const seats=[host,...guests];assert.ok(seats.every(c=>c.status===201));
    const sync=(c,command,input)=>post('sync',{matchId:c.state.matchId,command,input},c.token);
    await sync(host,{act:'choose',character:ROSTER[0].id});
    assert.match((await sync(guests[0],{act:'choose',character:ROSTER[0].id})).notice,/already/);
    await Promise.all(seats.map((c,i)=>sync(c,{act:'choose',character:ROSTER[i].id})));
    await Promise.all(seats.map(c=>sync(c,{act:'ready',ready:true})));
    const loading=await sync(host,{act:'start'});
    assert.equal(loading.state.phase,'loading');
    await new Promise(resolve=>setTimeout(resolve,3150));
    const match=await Promise.all(seats.map(c=>sync(c)));
    assert.equal(match.filter(c=>c.state.me.role==='Killer').length,1);
    assert.ok(match.every(c=>c.state.phase==='active'&&c.state.revealed===null));
    seats.forEach((c,i)=>c.state=match[i].state);
    const c=seats[2], initial=c.state.me;
    await sync(c,null,{seq:1,x:.5,z:0,yaw:0,aim:null,sprint:false});
    await new Promise(resolve=>setTimeout(resolve,160));
    assert.equal((await sync(c)).state.me.ack,1);
    const reconnected=await sync(c);
    assert.equal(reconnected.state.me.role,initial.role);
    assert.equal(reconnected.state.me.hp,initial.hp);
    assert.equal(reconnected.state.deadline,c.state.deadline);
    const gap=await sync(c,null,{seq:181,x:0,z:0,yaw:0,aim:null,sprint:false});
    assert.equal(gap.state.me.ack,181);
    assert.ok(reconnected.state.actors.every(a=>!Object.hasOwn(a,'role')));
    assert.equal((await post('sync',{matchId:c.state.matchId},'unknown')).status,401);
  }finally{await new Promise(resolve=>service.close(resolve));}
});

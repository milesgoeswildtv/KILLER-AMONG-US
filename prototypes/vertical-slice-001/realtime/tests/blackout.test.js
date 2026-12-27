import assert from 'node:assert/strict';
import test from 'node:test';
import { BLACKOUT_RULES } from '../shared/config.js';
import { AFTER_OVERRIDE, GENERATORS, HATCHES, PANEL, RECOVERY, TERMINAL, blocked, distance,
  illuminated, lineClear, point, roomOpen, visibleTo } from '../shared/world.js';
import { createRealtime, prepareHq, addSeat, ROSTER, lobbyCommand, command, damage, input, paceFor, tick } from '../server/match.js';
import { view } from '../server/view.js';
import { route } from '../server/navigation.js';
import { blackoutSpawns } from '../server/blackout.js';

function clock(s,seconds){
  const end=s.now+seconds;
  while(s.now+1e-7<end){
    const next=Math.min(s.now+s.rules.step,end);
    for(const p of s.players)p.seenAt=next;
    tick(s,next,next-s.now);
  }
}
function create(overrides={}){
  const rules={...BLACKOUT_RULES,...overrides};
  const s=createRealtime('DARK23',{subject:'p0',name:'P0'},0,rules);
  for(let i=1;i<6;i++)addSeat(s,{subject:'p'+i,name:'P'+i});
  for(const [i,p] of s.players.entries()){
    lobbyCommand(s,p,{act:'choose',character:ROSTER[i].id});
    lobbyCommand(s,p,{act:'ready',ready:true});
  }
  return s;
}
function active(overrides={}){
  const s=create(overrides);
  lobbyCommand(s,s.players[0],{act:'start'},()=>0);
  clock(s,3.04);
  return [s,s.players[0],...s.players.slice(1)];
}
function put(p,at){Object.assign(p,at,{vx:0,vz:0,inputAt:0,stepDistance:0});}
function power(s,...ids){for(const id of ids)s.generators[id].progress=s.rules.repair;}
const use=(s,p,kind,id)=>command(s,p,{act:'interact',kind,id});
const attack=(s,p)=>command(s,p,{act:'attack'});

test('migrating a countdown in progress keeps the assigned Killer private until play starts',()=>{
  const s=create();
  lobbyCommand(s,s.players[0],{act:'start'},()=>0);
  const killer=s.players.find(p=>p.role==='Killer');
  prepareHq(s,()=>{throw Error('The existing assignment must survive migration');});
  for(const p of s.players){
    const snapshot=view(s,p);
    assert.equal(snapshot.lobbyRole,p.role);
    assert.equal(snapshot.seats.length,p===killer?6:5);
    if(p!==killer)assert.ok(!JSON.stringify(snapshot).includes(killer.id));
  }
  clock(s,3.04);
  assert.equal(view(s,s.players[1]).killer.id,killer.id);
});

test('the lobby never discloses roles and all seats receive the same authoritative reveal when the match initializes',()=>{
  const s=create();
  for(const p of s.players){
    const snapshot=view(s,p);
    assert.equal(snapshot.role,undefined);
    assert.equal(snapshot.killer,undefined);
    assert.ok(snapshot.seats.every(seat=>!('role' in seat)));
  }
  const world={rules:s.rules,gates:{},generators:{}};
  for(let seed=1;seed<=12;seed++){
    let random=seed;
    const spawns=blackoutSpawns(s.rules,2,n=>(random=(Math.imul(random,1664525)+1013904223)>>>0)%n);
    assert.equal(spawns.length,6);
    const survivors=spawns.filter((_,i)=>i!==2);
    for(const p of survivors){
      assert.ok(distance(p,spawns[2])>=s.rules.killerMinSpawnDistance);
      assert.ok(route(world,spawns[2],p,.45));
      assert.ok(survivors.every(other=>other===p||distance(p,other)>=s.rules.survivorMinSpawnDistance));
    }
  }
  lobbyCommand(s,s.players[0],{act:'start'},()=>0);
  for(const p of s.players){
    assert.equal(view(s,p).killer.id,s.players[0].id);
    assert.equal(view(s,p).revealed,s.players[0].id);
    assert.equal(view(s,p).role,p.role);
  }
  clock(s,3.1);
  assert.equal(s.lighting,3);
  for(const p of s.players){
    assert.ok(!p.inventory.length||p.inventory.every(item=>!item));
    command(s,p,{act:'flash'});assert.equal(view(s,p).me.flash,true);
    command(s,p,{act:'flash'});assert.equal(view(s,p).me.flash,false);
  }
});

test('darkness, powered quadrants, obstructions and floors use the same visibility for actors and pursuit',()=>{
  const [s,k,a]=active();
  put(k,point(20,27));put(a,point(20,29));
  assert.equal(visibleTo(s,k,a),false);
  clock(s,.16);
  assert.equal(k.chase.visible,false);
  assert.equal(view(s,k).actors.some(actor=>actor.id===a.id),false);
  command(s,k,{act:'flash'});k.aim=0;
  assert.equal(visibleTo(s,k,a),true);
  k.aim=Math.PI;
  assert.equal(visibleTo(s,k,a),false);
  power(s,'NW');
  for(const [id,p] of Object.entries(GENERATORS))assert.equal(illuminated(s,p),id==='NW');
  assert.equal(visibleTo(s,k,a),true);
  assert.equal(visibleTo(s,k,{...a,floor:'B1'}),false);
  assert.equal(visibleTo(s,k,point(12,27)),false);
  assert.deepEqual(view(s,a).quadrants,{NW:true,NE:false,SW:false,SE:false});
});

test('the Killer accelerates at 30-second steps, holds through the grace period, and resets after five seconds',()=>{
  const [s,k,a,b]=active();
  power(s,'NW');
  put(k,point(20,18));put(a,point(20,21));put(b,point(20,23));
  assert.equal(paceFor(s,k,false),s.rules.walk*.9);
  clock(s,.04);
  for(const speed of [.9333,.9667,1,1.0333,1.0667]){
    clock(s,30);
    assert.ok(Math.abs(paceFor(s,k,false)/s.rules.walk-speed)<1e-5);
  }
  put(a,point(43,24));clock(s,.12);
  assert.equal(k.chase.visible,true);
  put(b,point(43,24));clock(s,.04);
  assert.equal(k.chase.visible,false);
  clock(s,4.92);
  assert.equal(view(s,k).me.speedMultiplier,1.0667);
  put(b,point(20,23));clock(s,.04);
  assert.equal(view(s,k).me.speedMultiplier,1.0667);
  put(b,point(43,24));clock(s,5.08);
  assert.equal(view(s,k).me.speedMultiplier,.9);
  assert.equal(view(s,b).me.chase,null);
});

test('tunnel switch opens for 45 seconds, overrides only rearm it, and B1 has deliberate emergency release',()=>{
  const [s,k,a,b]=active();
  put(a,PANEL);
  assert.throws(()=>use(s,a,'tunnelSwitch','tunnel-switch'),/unavailable/);
  power(s,'NW','NE');
  use(s,a,'tunnelSwitch','tunnel-switch');clock(s,.68);
  const until=s.tunnel.until;
  assert.ok(Math.abs(until-s.now-45)<.09);
  assert.throws(()=>use(s,a,'tunnelSwitch','tunnel-switch'),/unavailable/);
  const hatch=HATCHES.find(h=>h.id==='west');
  put(b,point(hatch.x,hatch.z));use(s,b,'hatch',hatch.id);clock(s,1.15);
  assert.equal(b.floor,'B1');
  clock(s,until-s.now-.04);
  assert.equal(s.tunnel.state,'open');
  clock(s,.09);
  assert.equal(s.tunnel.state,'locked');
  assert.equal(b.floor,'B1');
  assert.throws(()=>use(s,a,'tunnelSwitch','tunnel-switch'),/unavailable/);
  put(k,point(hatch.x,hatch.z));
  assert.throws(()=>use(s,k,'hatch',hatch.id),/locked/);
  use(s,b,'hatch',hatch.id);clock(s,s.rules.tunnelOverride+.04);
  assert.deepEqual(s.tunnel,{state:'overridden',until:null});
  assert.equal(b.floor,'B1');
  assert.throws(()=>use(s,b,'hatch',hatch.id),/locked/);
  const release=HATCHES.find(h=>h.egress);
  put(b,point(release.x,release.z,'B1'));
  use(s,b,'hatch',release.id);clock(s,s.rules.emergencyRelease+.08);
  assert.equal(b.floor,'L0');
  use(s,a,'tunnelSwitch','tunnel-switch');clock(s,.7);
  assert.equal(s.tunnel.state,'open');
});

test('first down transfers an incapacitated Survivor and electricity pauses and resumes eligibility',()=>{
  const [s,,a,b]=active({firstDown:.3,recoveryLock:.6,secondaryRevive:.3,secondDown:.3});
  damage(s,a,'test');damage(s,a,'test');clock(s,.36);
  assert.equal(a.health,'INCAPACITATED');
  assert.equal(distance(a,RECOVERY),0);
  clock(s,2);assert.equal(view(s,a).me.afterhours.remaining,.6);
  assert.equal(view(s,a).me.afterhours.paused,true);
  power(s,'NW','SW');clock(s,.27);
  const remaining=a.recoveryRemaining;
  s.generators.SW.progress=0;clock(s,1);
  assert.equal(a.recoveryRemaining,remaining);
  power(s,'SW');clock(s,.4);
  assert.equal(a.health,'REVIVABLE');
  put(b,RECOVERY);
  command(s,b,{act:'revive',id:a.id});clock(s,.36);
  assert.equal(a.hp,1);
  damage(s,a,'test');clock(s,.36);
  assert.equal(a.health,'DEAD');
});

test('all four generators trigger Lockdown, trap occupants, and require an external Survivor override',()=>{
  const [s,k,a,b,c]=active({firstDown:.2,afterhoursOverride:.35,recoveryLock:.2,secondaryRevive:.25,natural:4});
  put(a,TERMINAL);
  assert.throws(()=>command(s,a,{act:'submit',suspect:k.character}),/No valid/);
  clock(s,6);assert.equal(s.outcome,null);
  damage(s,a,'test');damage(s,a,'test');clock(s,.24);
  put(b,RECOVERY);
  power(s,'NW','NE','SW','SE');clock(s,.04);
  assert.equal(s.outcome,'blackout');
  assert.equal(view(s,a).me.afterhours.paused,true);
  assert.equal(view(s,b).me.afterhoursLocked,true);
  assert.ok(['after','office','kitchen','control'].every(room=>!roomOpen(s,room)));
  assert.ok(blocked(s,point(16.98,29),17.06,29));
  put(b,point(16.90,29));
  assert.throws(()=>use(s,b,'afterOverride','after-override'));
  put(k,AFTER_OVERRIDE);
  assert.throws(()=>use(s,k,'afterOverride','after-override'),/outside Afterhours/);
  put(c,AFTER_OVERRIDE);
  use(s,c,'afterOverride','after-override');clock(s,.4);
  assert.equal(s.afterOpen,true);
  assert.equal(roomOpen(s,'after'),true);
  assert.equal(roomOpen(s,'control'),false);
  assert.equal(view(s,c).exits.B.eligible,false);
  clock(s,.25);assert.equal(a.health,'REVIVABLE');
  put(c,RECOVERY);command(s,c,{act:'revive',id:a.id});clock(s,.3);
  assert.equal(a.health,'INJURED');
});

test('all five incapacitated in Afterhours resolve a pre-Lockdown Killer win without marking them dead',()=>{
  const [s,,...survivors]=active({firstDown:.18});
  for(const p of survivors){damage(s,p,'test');damage(s,p,'test');}
  clock(s,.22);
  assert.equal(s.phase,'finished');
  assert.equal(s.winner,'Killer');
  assert.equal(s.outcome,null);
  assert.ok(survivors.every(p=>p.health==='INCAPACITATED'));
  assert.ok(s.players.every(p=>!p.action));
});

test('basic attacks hit healthy Survivors for one damage, validate the kit and cooldown, and stop at walls',()=>{
  const [s,k,a,b]=active({basicAttack:{...BLACKOUT_RULES.basicAttack,cooldown:.3,windup:.12}});
  put(k,point(20,27));put(a,point(20,28.4));put(b,point(20,29));
  k.aim=0;
  assert.throws(()=>command(s,k,{act:'attack',id:'unregistered'}),/unavailable/);
  assert.throws(()=>attack(s,a),/Lockdown/);
  attack(s,k);
  assert.throws(()=>attack(s,k),/cooling down/);
  clock(s,.16);
  assert.equal(a.hp,1);assert.equal(b.hp,2);
  assert.equal(s.events.filter(e=>e.type==='strike').length,1);
  clock(s,.22);
  put(k,point(17.78,25));put(a,point(16.4,25));k.aim=-Math.PI/2;
  assert.equal(lineClear(s,k,a),false);
  attack(s,k);clock(s,.16);
  assert.equal(a.hp,1);
});

test('a registered projectile uses its release origin and an authorized status while retaining one base damage',()=>{
  const projectile={id:'test-projectile',delivery:'projectile',range:5,width:.5,cooldown:1,windup:.15,
    animation:'strike',fx:'projectile',sound:'electrical',status:'TRACKED'};
  const [s,k,a]=active({characterAttacks:{[ROSTER[0].id]:projectile}});
  put(k,point(20,27));put(a,point(20,31));k.aim=0;
  command(s,k,{act:'attack',id:projectile.id});
  put(k,point(20,22));
  clock(s,.20);
  assert.equal(a.hp,1);
  assert.equal(a.status.TRACKED.owner,k.id);
  assert.equal(view(s,k).me.basicAttack.id,projectile.id);
});

test('PARANØIA is a private Boolean with hysteresis, and hidden PREY audio carries no coordinates',()=>{
  const [s,k,a]=active({preyMinInterval:.2,preyMaxInterval:.2});
  put(k,point(20,25));put(a,point(20,31.9));clock(s,.08);
  assert.equal(view(s,a).me.paranoia,true);
  assert.equal(view(s,k).me.paranoia,false);
  assert.equal(view(s,a).actors.some(other=>other.id===k.id),false);
  put(a,point(20,32.7));clock(s,.08);
  assert.equal(view(s,a).me.paranoia,true);
  put(a,point(20,33.2));clock(s,.08);
  assert.equal(view(s,a).me.paranoia,false);
  put(a,point(20,30));
  damage(s,a,'test');clock(s,.46);
  const audible=view(s,k).events.filter(e=>e.type==='prey');
  assert.ok(audible.length>0);
  assert.ok(audible.every(e=>e.place===null&&![e.id].includes(a.id)&&!('player' in e)));
  const before=s.events.filter(e=>e.type==='prey').length;
  Object.assign(a,{hp:2,health:'HEALTHY'});
  clock(s,.7);
  assert.equal(s.events.filter(e=>e.type==='prey').length,before);
  put(a,point(20,30,'B1'));clock(s,.08);
  assert.equal(view(s,a).me.paranoia,false);
});

test('skill checks are private, reject spoofed and repeated responses, and three failures overload once',()=>{
  const [s,,a,b,c]=active({skillCheckMinInterval:.04,skillCheckMaxInterval:.04,staticShockDuration:.16});
  const id='NW';
  const record=s.generators[id];
  for(const p of [a,b,c]){put(p,GENERATORS[id]);use(s,p,'repair',id);}
  clock(s,.09);
  const check=view(s,a).me.skillCheck;
  assert.ok(check&&distance(check,GENERATORS[id])<=s.rules.skillCheckRadius);
  assert.equal(view(s,b).actors.some(actor=>actor.skillCheck),false);
  assert.throws(()=>command(s,b,{act:'skillCheck',id:check.id}),/expired or already/);
  command(s,a,{act:'skillCheck',id:check.id});
  assert.throws(()=>command(s,a,{act:'skillCheck',id:check.id}),/expired or already/);
  assert.equal(record.tallies??0,0);
  clock(s,.09);
  const progress=record.progress;
  command(s,a,{act:'cancel'});
  assert.equal(record.tallies,1);
  clock(s,.08);
  assert.equal(record.progress,progress);
  input(s,b,{seq:1,x:0,z:-1,yaw:0,sprint:false,aim:null});clock(s,.04);
  assert.equal(record.tallies,2);
  b.inputAt=0;
  use(s,a,'repair',id);use(s,b,'repair',id);
  clock(s,.1);
  damage(s,b,'test');use(s,b,'repair',id);
  clock(s,.1);
  assert.equal(record.tallies,2);
  clock(s,3.12);
  assert.equal(record.progress,0);
  assert.equal(record.tallies,0);
  assert.equal(a.hp,1);assert.equal(b.health,'DOWN');assert.equal(c.hp,1);
  assert.ok([a,b,c].every(p=>!p.skillCheck&&!p.action));
  assert.equal(s.events.filter(e=>e.type==='overload').length,1);
  clock(s,4);
  assert.equal(s.events.filter(e=>e.type==='overload').length,1);
});

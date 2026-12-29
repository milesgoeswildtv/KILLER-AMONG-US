import assert from 'node:assert/strict';
import test from 'node:test';
import {V6_RULES} from '../shared/config.js';
import {APPROVED_KIT} from '../shared/kit-tuning.js';
import {roster,kitFor} from '../shared/roster.js';
import {FLOORS,GENERATORS,LOOT,lineClear,point,roomOpen,visibleTo} from '../shared/world.js';
import {addSeat,command,createRealtime,damage,lobbyCommand,tick,upgradeInventory} from '../server/match.js';
import {nextSkillAt} from '../server/blackout.js';
import {setEffect} from '../server/kit-effects.js';
import {route} from '../server/navigation.js';
import {makeServer} from '../server/http.js';
import {view} from '../server/view.js';

function advance(match,duration){
  const end=match.now+duration;
  while(match.now<end-1e-8){
    const now=Math.min(end,match.now+match.rules.step);
    for(const player of match.players)player.seenAt=now;
    tick(match,now,now-match.now);
  }
}
function fixture(characters){
  const ids=[...characters,...roster.map(entry=>entry.id).filter(id=>!characters.includes(id))].slice(0,6);
  const match=createRealtime('ARCH55',{subject:'p0',name:'Player zero'},0,V6_RULES);
  for(let i=1;i<6;i++)addSeat(match,{subject:'p'+i,name:'Player '+i});
  for(const [i,player] of match.players.entries()){
    lobbyCommand(match,player,{act:'choose',character:ids[i]});
    lobbyCommand(match,player,{act:'ready',ready:true});
  }
  lobbyCommand(match,match.players[0],{act:'start'},()=>0);
  advance(match,3.05);
  return [match,...match.players];
}
const cast=(match,player,id,options={})=>command(match,player,{act:'kit',id,...options});
const use=(match,player,kind,id)=>command(match,player,{act:'interact',kind,id});
const place=(player,x,z,floor='L0')=>Object.assign(player,point(x,z,floor));
const near=(player,position)=>place(player,position.x,position.z,position.floor);
const power=(match,id)=>{match.generators[id].progress=match.rules.repair;};

test('one item fits in the loadout through pickup, transfer and drop',()=>{
  const [match,,player,teammate]=fixture(['occultist','queenpin','raven']);
  near(teammate,player);
  const location={floor:player.floor,x:player.x,z:player.z};
  match.items.push({id:'first-item',type:'healthPack',...location},{id:'second-item',type:'lockpick',...location});
  command(match,player,{act:'pickup',id:'first-item'});
  assert.throws(()=>command(match,player,{act:'pickup',id:'second-item'}),/held item first/);
  assert.deepEqual(view(match,player).me.inventory.map(item=>item?.id),['first-item']);
  assert.ok(!view(match,player).contacts.some(contact=>contact.act==='pickup'));
  command(match,teammate,{act:'pickup',id:'second-item'});
  assert.throws(()=>command(match,player,{act:'transfer',target:teammate.id}),/already holding an item/);
  command(match,teammate,{act:'drop'});
  command(match,player,{act:'transfer',target:teammate.id});
  command(match,player,{act:'pickup',id:'second-item'});
  assert.deepEqual(player.inventory.map(item=>item.id),['second-item']);
  assert.deepEqual(teammate.inventory.map(item=>item.id),['first-item']);
  assert.equal(match.items.length,0);
});

test('an older room keeps its selected item and drops extras once',()=>{
  const [match,,player]=fixture(['occultist','queenpin']);
  match.rules={...match.rules,inventory:4};
  player.inventory=[{id:'old-lockpick',type:'lockpick'},null,{id:'kept-pack',type:'healthPack'},null];
  player.selected=2;
  player.action={kind:'heal',slot:2,itemId:'kept-pack'};
  assert.equal(upgradeInventory(match),true);
  assert.equal(match.rules.inventory,1);
  assert.deepEqual(player.inventory,[{id:'kept-pack',type:'healthPack'}]);
  assert.equal(player.selected,0);
  assert.equal(player.action.slot,0);
  assert.deepEqual(match.items,[{id:'old-lockpick',type:'lockpick',floor:player.floor,x:player.x,z:player.z}]);
  assert.equal(upgradeInventory(match),false);
  assert.equal(match.items.length,1);
});

test('the thirteen loadout archetypes preserve all 72 authored role slots',()=>{
  assert.equal(roster.length,13);
  assert.equal(new Set(roster.flatMap(c=>Object.values(c.variants).map(v=>v.art))).size,25);
  assert.equal(roster.flatMap(c=>Object.values(c.kits).flat()).length,72);
  for(const entry of roster){
    assert.equal(kitFor(entry.id,'Killer').filter(slot=>slot.id==='attack').length,entry.id==='prismite'?0:1);
    assert.ok(kitFor(entry.id,'Survivor').every(slot=>slot.id!=='attack'));
  }
});

test('six authenticated seat sessions reveal roles only on the actual match start and reconnect with role kit intact',async()=>{
  const service=makeServer({rules:V6_RULES});
  await new Promise((resolve,reject)=>service.once('error',reject).listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+service.address().port+'/realtime/api/';
  const post=async(endpoint,data,token,cookie)=>{
    const response=await fetch(base+endpoint,{method:'POST',body:JSON.stringify(data),headers:{
      'Content-Type':'application/json',...(token&&{Authorization:'Bearer '+token}),...(cookie&&{Cookie:cookie}),
    }});
    assert.ok(response.ok,endpoint+' '+response.status);
    return response.json();
  };
  try{
    const cookies=await Promise.all(roster.slice(0,6).map(async(character,index)=>{
      const res=await fetch(base+'loadouts');
      const cookie=res.headers.get('set-cookie').split(';')[0];
      const profile=await res.json();
      const updated=await post('loadouts',{action:'equip',role:'survivor',character:character.id,revision:profile.revision},null,cookie);
      await post('loadouts',{action:'equip',role:'killer',character:roster[index+6].id,revision:updated.revision},null,cookie);
      return cookie;
    }));
    const host=await post('create',{},null,cookies[0]);
    const guests=await Promise.all(cookies.slice(1).map(cookie=>post('join',{code:host.state.code},null,cookie)));
    const seats=[host,...guests];
    const sync=(seat,command,input)=>post('sync',{matchId:seat.state.matchId,command,input},seat.token);
    for(const seat of seats){
      const before=seat.state.seats.find(player=>player.id===seat.state.meId);
      assert.ok(before.character);
      await sync(seat,{act:'ready',ready:true});
    }
    const loading=await sync(host,{act:'start'});
    assert.equal(loading.state.phase,'loading');
    seats.forEach(seat=>seat.state=loading.state);
    for(const seat of seats){
      const snapshot=(await sync(seat)).state;
      assert.equal(snapshot.killer,undefined);
      assert.equal(snapshot.role,undefined);
      assert.equal(snapshot.me,undefined);
      assert.ok(snapshot.seats.every(p=>!p.role));
    }
    await new Promise(resolve=>setTimeout(resolve,3100));
    const snapshots=await Promise.all(seats.map(seat=>sync(seat)));
    const killer=snapshots.find(({state})=>state.me.role==='Killer').state.me;
    for(const [index,{state}] of snapshots.entries()){
      assert.equal(state.killer.id,killer.id);
      assert.equal(state.me.kit.length,3);
      assert.equal(state.me.character,roster[index+(state.me.role==='Killer'?6:0)].id);
      const reply=await sync(seats[index],{act:'flash'},{seq:1,x:0,z:0,yaw:0,sprint:false,aim:0});
      assert.equal(reply.state.me.ack,1);
      assert.equal(reply.state.me.flash,true);
      assert.equal(reply.state.me.kit[1].id,state.me.kit[1].id);
    }
  }finally{await new Promise(resolve=>service.close(resolve));}
});

test('blood bond absorbs one hit, breaks its sigil and does not change DØWN history',()=>{
  const [match,killer,occultist,ally]=fixture(['queenpin','occultist','raven']);
  const sigil=match.kitWorld.sigils.find(site=>site.room==='vault');
  near(occultist,sigil);near(ally,sigil);
  cast(match,occultist,'bloodBond',{target:sigil.id});
  assert.equal(damage(match,ally,'Test strike'),false);
  assert.equal(ally.hp,2);
  assert.equal(sigil.destroyed,true);
  assert.equal(damage(match,ally,'Test strike'),true);
  assert.equal(ally.hp,1);
  assert.equal(ally.downs,0);
  assert.throws(()=>cast(match,killer,'bloodBond',{target:sigil.id}),/role/);
});

test('clock extension and proximity acceleration share the authoritative repair check',()=>{
  const [match,disruptor,opportunist]=fixture(['disruptor','opportunist']);
  near(disruptor,GENERATORS.NW);near(opportunist,GENERATORS.NW);
  assert.ok(nextSkillAt(match,()=>.5,opportunist)-match.now<nextSkillAt(match,()=>.5)-match.now);
  cast(match,opportunist,'borrowedTime',{target:'NW'});
  assert.throws(()=>cast(match,opportunist,'onTime'),/cooling/);
  use(match,opportunist,'repair','NW');
  opportunist.nextSkill=match.now;
  advance(match,.05);
  assert.equal(opportunist.skillCheck.expires-opportunist.skillCheck.issuedAt,match.rules.skillCheckResponseTime+APPROVED_KIT.extraCheckTime);
  command(match,opportunist,{act:'cancel'});
  assert.equal(match.generators.NW.borrowed,false);
  assert.equal(match.generators.NW.tallies,1);
});

test('sealed room can be opened only by a Survivor at a physical entry',()=>{
  const [match,killer,survivor]=fixture(['queenpin','ghost']);
  power(match,'NW');power(match,'NE');
  cast(match,killer,'lockIn',{target:'control'});
  assert.equal(roomOpen(match,'control'),false);
  assert.throws(()=>command(match,killer,{act:'kitCounter',target:'control:0',mode:'unlock'}));
  place(survivor,25.4,11);
  const override=view(match,survivor).contacts.find(contact=>contact.act==='kitCounter'&&contact.mode==='unlock');
  assert.equal(override.target,'control:0');
  command(match,survivor,override);
  advance(match,match.rules.kitTuning.manualOverride+.05);
  assert.equal(roomOpen(match,'control'),true);
});

test('a lit zone reveals eligible objects and GHØST cannot be exposed by quality presets',()=>{
  const [match,ghost,raven,observer]=fixture(['ghost','raven','occultist']);
  place(ghost,20,19);place(raven,20,18);place(observer,20,20);
  assert.equal(visibleTo(match,observer,ghost),false);
  raven.kit.charges={color:0x63dcf5,count:1};
  cast(match,raven,'lightNight',{position:{x:20,z:19}});
  advance(match,.25);
  assert.equal(visibleTo(match,observer,ghost),true);
  const glow=view(match,observer).kitObjects.find(item=>item.kind==='glow');
  assert.ok(glow);
  command(match,observer,{act:'kitCounter',target:glow.id,mode:'remove'});
  advance(match,match.rules.kitTuning.channel+.04);
  assert.ok(match.kitWorld.fields.some(item=>item.kind==='glowPool'));
  advance(match,match.rules.kitTuning.glowPoolLife+.04);
  assert.equal(visibleTo(match,observer,ghost),false);
});

test('ØVERDØSE antidote removes only the linked restriction and expiry uses the normal down pipeline',()=>{
  const [match,killer,survivor]=fixture(['toxicologist','raven']);
  const antidotes=Object.values(match.loot).filter(box=>box.antidote);
  assert.ok(antidotes.length>0);
  setEffect(match,survivor,'OVERDOSE',APPROVED_KIT.overdoseTime,killer,'overdose');
  setEffect(match,survivor,'EXHAUSTED',20,killer,'independent');
  survivor.inventory[0]={id:'qa-antidote',type:'antidote'};
  command(match,survivor,{act:'use',slot:0});
  assert.ok(survivor.status.EXHAUSTED);
  assert.equal(survivor.status.OVERDOSE,undefined);
  assert.equal(survivor.inventory[0],null);
  setEffect(match,survivor,'OVERDOSE',.1,killer,'overdose');
  advance(match,.25);
  assert.equal(survivor.health,'DOWN');
  assert.equal(survivor.downs,1);
});

test('carrier and passenger keep their state when the DØWN timer expires during a carry',()=>{
  const [match,,wildcard,survivor]=fixture(['remnant','wildcard','raven']);
  place(wildcard,20,19);place(survivor,20.5,19);
  damage(match,survivor,'Test strike');damage(match,survivor,'Test strike');
  const original=survivor.until;
  cast(match,wildcard,'gotYou',{target:survivor.id});
  assert.equal(survivor.until,original);
  assert.equal(survivor.kit.carriedBy,wildcard.id);
  survivor.until=match.now+.04;
  advance(match,.09);
  assert.equal(survivor.health,'INCAPACITATED');
  assert.equal(survivor.downs,1);
  assert.equal(wildcard.kit.carry,null);
});

test('the service bypass and maintenance loops remain reachable after expansion',t=>{
  const [match]=fixture(['ghost']);
  const routes=[
    [point(62,19),point(74.5,51)],
    [point(20,57),point(56,66)],
    [point(43,30,'B1'),point(57,44,'B1')],
    [point(20,48,'B1'),point(31,59,'B1')],
  ];
  for(const [from,to] of routes){
    const found=route(match,from,to);
    assert.ok(found);
    assert.ok(found.path.every((step,index)=>index===0||lineClear(match,found.path[index-1],step)));
    t.diagnostic(from.floor+' '+found.distance.toFixed(1)+' m');
  }
  const area=FLOORS.L0.tiles.reduce((sum,tile)=>sum+(tile.x2-tile.x1)*(tile.z2-tile.z1),0);
  assert.ok(area>2300);
  assert.ok(LOOT.every(target=>target.floor==='L0'));
  t.diagnostic('L0 floor union '+area.toFixed(1)+' m²');
});

for(const archetype of roster){
  test(archetype.name+' basic attack applies one authoritative hit and enforces cooldown',()=>{
    const [match,killer,survivor]=fixture([archetype.id,archetype.id==='occultist'?'raven':'occultist']);
    place(killer,20,19);place(survivor,20,20.1);killer.aim=0;
    command(match,killer,{act:'attack'});
    assert.throws(()=>command(match,killer,{act:'attack'}),/cooling/);
    assert.throws(()=>command(match,survivor,{act:'attack'}));
    advance(match,1.9);
    assert.equal(survivor.hp,1);
    assert.equal(survivor.downs,0);
    const own=view(match,killer).me;
    if(archetype.id==='prismite')assert.equal(own.basicAttack.id,'basic');
    else assert.equal(own.kit[1].id,'attack');
  });
}

test('FIRESTARTER crate ignition consumes original supply and Killer counterplay cannot rearm it',()=>{
  const [match,killer,firestarter]=fixture(['occultist','firestarter']);
  const crate=LOOT.find(item=>item.room==='vault');
  near(firestarter,crate);near(killer,crate);
  cast(match,firestarter,'crateIgnite',{target:crate.id});
  advance(match,match.rules.signatureWindup+.05);
  assert.ok(match.loot[crate.id].burn);
  assert.equal(match.loot[crate.id].item,null);
  const flames=match.kitWorld.fields.find(item=>item.crate===crate.id);
  command(match,killer,{act:'kitCounter',mode:'remove',target:flames.id});
  advance(match,match.rules.kitTuning.channel+.05);
  assert.equal(match.loot[crate.id].burn,null);
  firestarter.kit.cooldowns={};
  assert.throws(()=>cast(match,firestarter,'crateIgnite',{target:crate.id}),/already/);
});

test('removing SHUT UP from a revived player does not change life history or block revival',()=>{
  const [match,killer,downed,helper]=fixture(['wildcard','ghost','raven']);
  place(killer,20.5,19);place(downed,20,19);place(helper,20,18.2);
  damage(match,downed,'Test strike');damage(match,downed,'Test strike');
  cast(match,killer,'shutUp',{target:downed.id});
  advance(match,match.rules.kitTuning.channel+.05);
  assert.throws(()=>command(match,downed,{act:'yell'}),/muffled/);
  assert.equal(view(match,downed).me.muffled,true);
  command(match,helper,{act:'revive',id:downed.id});
  advance(match,match.rules.fieldRevive+.05);
  assert.equal(downed.hp,1);
  assert.equal(downed.downs,1);
  assert.equal(view(match,downed).me.muffled,false);
});

test('DELINQUENT fake down cannot be used to perform a real revive or carried as a casualty',()=>{
  const [match,killer,delinquent,wildcard]=fixture(['occultist','delinquent','wildcard']);
  place(killer,20,19);place(delinquent,20.6,19);place(wildcard,19.6,19);
  cast(match,delinquent,'playDead');
  command(match,wildcard,{act:'flash'});wildcard.aim=Math.PI/2;
  assert.equal(view(match,wildcard).actors.find(p=>p.id===delinquent.id)?.health,'DOWN');
  assert.throws(()=>cast(match,wildcard,'gotYou',{target:delinquent.id}),/DØWNED/);
  assert.throws(()=>command(match,wildcard,{act:'revive',id:delinquent.id}));
  assert.equal(delinquent.hp,2);
  assert.equal(delinquent.downs,0);
});

test('WILDCARD upgrades the specific original item once, preserves its charges through pickup and uses one',()=>{
  const [match,,wildcard]=fixture(['occultist','wildcard']);
  const crate=LOOT.find(item=>item.room==='vault');
  near(wildcard,crate);
  Object.assign(match.loot[crate.id],{original:'tiltJuice',searched:true});
  cast(match,wildcard,'fiveFingers',{target:crate.id});
  advance(match,match.rules.kitTuning.channel+.05);
  const item=match.items.find(candidate=>candidate.upgraded);
  assert.equal(item.uses,2);assert.equal(item.type,'tiltJuice');
  command(match,wildcard,{act:'pickup',id:item.id});
  command(match,wildcard,{act:'use',slot:0});
  assert.equal(wildcard.inventory[0].uses,1);
  wildcard.kit.cooldowns={};
  assert.throws(()=>cast(match,wildcard,'fiveFingers',{target:crate.id}),/No upgrade/);
});

test('GHØST quadrant power cut requires a survivor to pass the restoration check',()=>{
  const [match,killer,survivor]=fixture(['ghost','raven']);
  near(killer,GENERATORS.NW);near(survivor,GENERATORS.NW);
  power(match,'NW');
  cast(match,killer,'quadrantBlackout',{target:'NW'});
  advance(match,match.rules.kitTuning.channel+.05);
  assert.equal(match.kitWorld.cut.NW,true);
  assert.equal(view(match,survivor).quadrants.NW,false);
  use(match,survivor,'repair','NW');
  command(match,survivor,{act:'skillCheck',id:survivor.skillCheck.id});
  assert.equal(match.kitWorld.cut.NW,undefined);
  assert.equal(view(match,survivor).quadrants.NW,true);
});

test('DISRUPTØR wire sabotage fires one stun and removes the wired state',()=>{
  const [match,killer,disruptor]=fixture(['queenpin','disruptor']);
  near(killer,GENERATORS.NW);near(disruptor,GENERATORS.NW);
  power(match,'NW');
  cast(match,disruptor,'crossedWires',{target:'NW'});
  command(match,killer,{act:'sabotage',id:'NW'});
  advance(match,match.rules.sabotage+.05);
  assert.ok(killer.status.STUNNED);
  assert.equal(match.generators.NW.progress,0);
  assert.equal(match.generators.NW.crossedWires,undefined);
});

test('all five first-down patients in unpowered AFTERHØURS end the V6 match for the Killer',()=>{
  const [match,,...survivors]=fixture(['queenpin']);
  for(const survivor of survivors){
    damage(match,survivor,'Fixture injury');
    damage(match,survivor,'Fixture first down');
    survivor.until=match.now+.04;
  }
  advance(match,.08);
  assert.equal(match.phase,'finished');
  assert.equal(match.winner,'Killer');
  assert.ok(survivors.every(survivor=>survivor.health==='INCAPACITATED'));
  assert.match(match.endReason,/AFTERHØURS/);
});

test('four generators trigger V6 LØCKDØWN and the opened extraction can finish a Survivor win',()=>{
  const [match,,...survivors]=fixture(['queenpin']);
  match.rules={...match.rules,extraction:.24};
  for(const id of Object.keys(GENERATORS))power(match,id);
  advance(match,.08);
  assert.ok(match.outcome);
  assert.equal(match.contracted,true);
  for(const survivor of survivors)place(survivor,35,30.8);
  use(match,survivors[0],'extract','A');
  advance(match,.28);
  assert.ok(match.exits.A.open);
  for(const survivor of survivors)if(survivor.health!=='ESCAPED')use(match,survivor,'extract','A');
  advance(match,.08);
  assert.equal(match.phase,'finished');
  assert.equal(match.winner,'Survivors');
});

test('ECHØ reports an apparent injury without a private owner, role or tracker payload',()=>{
  const [match,killer,ghost]=fixture(['remnant','ghost']);
  place(killer,20,19);place(ghost,20,20);
  killer.flash=true;killer.aim=0;
  cast(match,ghost,'echo');
  advance(match,.05);
  const decoy=match.kitWorld.fields.find(field=>field.kind==='decoy');
  const snapshot=view(match,killer);
  const apparent=snapshot.actors.find(actor=>actor.id===decoy.id);
  assert.equal(apparent.health,'INJURED');
  assert.equal(apparent.owner,undefined);
  assert.equal(apparent.role,undefined);
  assert.equal(snapshot.kitObjects.some(object=>object.id===decoy.id),false);
  assert.equal(snapshot.tracked.some(track=>track.id===decoy.id),false);
});

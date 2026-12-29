import { perkValue } from '../shared/perk-effects.js';
import { emitPerkEvent, initializePerks } from './perks.js';
import { defaultProfile, matchmakingLoadouts, standardLoadout } from '../shared/loadouts.js';
import { roleKey, roster } from '../shared/roster.js';
import { GameError } from '../../../../server/lobby.js';
import { createMatch, joinMatch, findPlayer, publicSeat, requireRule } from '../../../../server/lobby.js';
import { setupIntelligence } from '../../../../server/lockdown/concurrent/intelligence.js';
import { randomInt, shuffle } from '../../../../server/random.js';
import { RULES, ITEMS, TRAPS, ABILITIES, FINISHED_STATES, CIRCUITS } from '../shared/config.js';
import { advanceBots } from './bots.js';
import { advanceKits, applyKitDeaths, basicProjectile, consumeKitItem, doorNotice, generatorSabotaged, initializeKits,
  kitAttackHit, kitCounter, kitPace, kitStep, kitWork, kitYell, openedKitCrate, protectHit, recordInteraction,
  tuning, uncarry, useKit, v6 } from './kits.js';
import { setEffect, expireEffects } from './kit-effects.js';
import { afterhoursPatient, advanceChase, attackFor, blackoutSpawns, insideAfterhours, movementMultiplier,
  newSkill, nextSkillAt, paranoia } from './blackout.js';
import {
  GENERATORS, GATES, HATCHES, SPAWNS, STATIC_TARGETS, LOOT, EXITS, RECOVERY, TERMINAL, PANEL,
  distance, lineClear, roomAt, areaAt, blocked, circuit, fullPower, powered, protectedGenerator, roomOpen, stepSurface, inDarkness,
} from '../shared/world.js';

export const ROSTER=roster;
const randomUUID=()=>crypto.randomUUID();
const characterIds=new Set(ROSTER.map(x=>x.id));
const alive=p=>p&&!FINISHED_STATES.includes(p.health);
const standing=p=>alive(p)&&p.hp>0;
const known=(p,key)=>Boolean(p.status?.[key]);
const canAct=p=>standing(p)&&!known(p,'STUNNED')&&!known(p,'CRIPPLED')&&!known(p,'SHOOK')&&!p.kit?.carriedBy&&!p.kit?.fake;
const canMove=p=>(standing(p)||p.health==='DOWN')&&!known(p,'STUNNED')&&!known(p,'SHOOK')&&!p.kit?.carriedBy;
const owns=(p,type)=>p.inventory.some(item=>item?.type===type);
const target=(kind,id,floor='L0')=>STATIC_TARGETS.find(t=>t.kind===kind&&t.id===id&&t.floor===floor);
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const near=(s,a,b,range=s.rules.reach)=>b&&a.floor===b.floor&&distance(a,b)<=range&&lineClear(s,a,b);
const inArea=(s,a,b)=>a.floor===b.floor&&distance(a,b)<=s.rules.maintenance&&lineClear(s,a,b);
const readyState=()=>({x:0,z:0,yaw:0,aim:null,sprint:false});
const noteText=t=>typeof t==='string'?t.trim().slice(0,180):'';
const message=(s,p,text)=>{p.messages.push({id:++s.eventId,text,time:s.now});if(p.messages.length>24)p.messages.shift();};
const location=p=>({x:p.x,z:p.z,floor:p.floor});

export function createRealtime(code,identity,now,rules=RULES){
  const state=createMatch(code,identity);
  state.players[0].seenAt=now;
  Object.assign(state,{rules,now,createdAt:now,eventId:0,matchId:randomUUID()});
  if(identity.selection){
    state.selectionsLocked=true;
    state.players[0].selection=structuredClone(identity.selection);
  }
  return state;
}
// Persist the hidden slot before anyone selects a character. A replacement
// takes a vacant slot without changing the sides of players already in HQ.
export function prepareHq(s,random=randomInt){
  const used=new Set(s.players.map(p=>p.hqSlot).filter(Number.isInteger));
  for(const p of s.players){
    if(Number.isInteger(p.hqSlot))continue;
    let slot=0;
    while(used.has(slot))slot++;
    p.hqSlot=slot;used.add(slot);
  }
  if(s.killerSlot===undefined){
    const assigned=s.phase==='loading'&&s.players.find(p=>p.role==='Killer');
    s.killerSlot=assigned?assigned.hqSlot:random(s.rules.seats);
  }
  if(s.selectionsLocked&&s.phase==='lobby') applySelections(s,random);
}
const hqKiller=(s,p)=>s.killerSlot!==undefined&&p.hqSlot===s.killerSlot;
const sameSide=(s,a,b)=>hqKiller(s,a)===hqKiller(s,b);
const connected=(s,p)=>p.bot||(!p.socketOffline&&s.now-(p.seenAt??s.createdAt)<9);
function selectionFor(player, killerSlot){
  return player.selection?.[roleKey(player.hqSlot===killerSlot?'Killer':'Survivor')];
}

function uniqueSelections(s,killerSlot){
  const occupied=new Set();
  return s.players.filter(p=>!p.bot&&p.hqSlot!==killerSlot).every(p=>{
    const character=selectionFor(p,killerSlot)?.character;
    if(!characterIds.has(character)||occupied.has(character))return false;
    occupied.add(character);
    return true;
  });
}

function applySelections(s,random){
  const occupied=new Set();
  for(const p of s.players){
    if(p.bot)continue;
    const selected=selectionFor(p,s.killerSlot);
    Object.assign(p,{character:selected?.character??null,loadout:selected});
    if(p.character&&!hqKiller(s,p))occupied.add(p.character);
  }
  for(const p of s.players){
    if(!p.bot)continue;
    const available=ROSTER.filter(c=>hqKiller(s,p)||!occupied.has(c.id));
    const chosen=available.find(c=>c.id===p.character)??available[random(available.length)];
    Object.assign(p,{character:chosen.id,name:chosen.name,loadout:{character:chosen.id,...standardLoadout()}});
    if(!hqKiller(s,p))occupied.add(chosen.id);
  }
}

export function migrateHqSelections(s){
  if(s.phase!=='lobby'||s.selectionsLocked)return false;
  prepareHq(s);
  const occupied=new Set(s.players.filter(p=>!p.bot&&!hqKiller(s,p)&&characterIds.has(p.character)).map(p=>p.character));
  for(const p of s.players){
    if(p.bot)continue;
    const selection=matchmakingLoadouts(defaultProfile(p.subject));
    const role=roleKey(hqKiller(s,p)?'Killer':'Survivor');
    const selected=characterIds.has(p.character)?p.character:selection[role].character;
    if(!p.character&&!hqKiller(s,p)&&occupied.has(selected)){
      p.selection=null;p.ready=false;
      continue;
    }
    selection[role]={character:selected,...standardLoadout()};
    p.selection=selection;
    if(!hqKiller(s,p))occupied.add(selected);
  }
  s.selectionsLocked=true;
  applySelections(s,randomInt);
  return true;
}

export function addSeat(state,identity){
  if(seat(state,identity.subject)){
    seat(state,identity.subject).seenAt=state.now;
    return;
  }
  // A refused selection must not evict a bot or mutate any existing seat.
  const draft={...state,players:[...state.players]};
  joinMatch(draft,identity,state.rules.seats);
  const player=findPlayer(draft,identity.subject);
  player.seenAt=state.now;
  if(state.selectionsLocked){
    requireRule(identity.selection,'Equip your loadouts in the Degen List.');
    player.selection=structuredClone(identity.selection);
    const used=new Set(draft.players.filter(other=>other!==player).map(other=>other.hqSlot));
    let slot=0;
    while(used.has(slot))slot++;
    player.hqSlot=slot;
    const character=selectionFor(player,state.killerSlot)?.character;
    requireRule(characterIds.has(character),'Equip a valid Degen for each role.');
    requireRule(hqKiller(state,player)||!draft.players.some(other=>other!==player&&!other.bot&&
      !hqKiller(state,other)&&selectionFor(other,state.killerSlot)?.character===character),
      'Your equipped Degen is already in use on your side. Equip another in the Degen List and rejoin.');
  }
  Object.assign(state,{players:draft.players,host:draft.host});
  if(state.killerSlot!==undefined)prepareHq(state);
}
export function seat(state,subject){return findPlayer(state,subject);}
export function publicLobby(state,player){
  const hq=state.killerSlot!==undefined&&['lobby','loading'].includes(state.phase);
  const killer=hqKiller(state,player);
  const visible=hq&&!killer?state.players.filter(p=>!hqKiller(state,p)):state.players;
  return {
    ...(hq&&{lobbyRole:killer?'Killer':'Survivor',occupied:state.players.length,
      readyCount:state.players.filter(p=>p.ready&&connected(state,p)).length,
      hasBots:state.players.some(p=>p.bot),lobbyEvents:state.lobbyEvents===true}),
    code:state.code, phase:state.phase, matchId:state.matchId, now:state.now,
    startAt:state.startAt, host:player.subject===state.host, meId:player.id,
    seats:visible.map(p=>({...publicSeat(state,p),skin:p.loadout?.skin,connected:connected(state,p)})),
  };
}
function beginMatch(s,random){
  const candidates=SPAWNS.filter(p=>!blocked({rules:s.rules,gates:{},generators:{},contracted:false},p,p.x,p.z));
  const legacySpawns=s.rules.blackout?null:shuffle(candidates,random).slice(0,s.rules.seats);
  const killer=s.killerSlot===undefined?random(s.rules.seats):s.players.findIndex(p=>hqKiller(s,p));
  const spawns=s.rules.blackout?blackoutSpawns(s.rules,killer,random):legacySpawns;
  requireRule(spawns?.length===s.rules.seats,'The map does not have enough separated valid spawns.');
  s.phase='loading';
  s.matchId=randomUUID();
  s.startAt=s.now+3;
  s.startedAt=s.startAt;
  s.deadline=s.startAt+s.rules.absolute;
  s.outcome=null;s.revealed=null;s.contracted=false;s.fullAt=null;s.lighting=0;
  s.winner=null;s.endReason=null;
  s.generators=Object.fromEntries(Object.keys(GENERATORS).map(id=>[id,{progress:0,sabotaged:false}]));
  s.exits={A:{progress:0,open:false},B:{progress:0,open:false}};
  s.gates=Object.fromEntries(GATES.map(g=>[g.id,{state:'open',until:null,by:null}]));
  const inventory=shuffle(Object.entries(s.rules.loot).flatMap(([type,n])=>Array.from({length:n},()=>({id:randomUUID(),type}))),random);
  const sites=shuffle(LOOT,random);
  s.loot=Object.fromEntries(sites.map((t,i)=>[t.id,{item:inventory[i]??null,searched:false,burn:null}]));
  s.traps=[];s.items=[];s.notes=[];s.submissions=new Map();s.events=[];
  s.players.forEach((p,i)=>Object.assign(p,{
    ...spawns[i],role:i===killer?'Killer':'Survivor',facing:0,aim:0,vx:0,vz:0,
    health:'HEALTHY',hp:2,downs:0,stepDistance:0,stamina:s.rules.stamina,spentAt:-Infinity,exhausted:false,
    status:{},flash:false,ready:true,inventory:Array(s.rules.inventory).fill(null),selected:0,
    action:null,attack:null,cooldowns:{},input:readyState(),inputAt:0,inputSeq:0,
    intelligence:[],submitted:false,messages:[],lastChance:false,until:null,seenAt:s.now,
    skillCheck:null,nextSkill:null,paranoia:false,preyAt:null,recoveryRemaining:null,
  }));
  initializeKits(s,s.players[killer],random);
  s.players.forEach(p=>initializePerks(p));
  if(s.rules.blackout){
    s.revealed=v6(s)?null:s.players[killer].id;
    s.lighting=3;
    s.tunnel={state:'available',until:null};
    s.afterOpen=false;
    s.players[killer].chase={elapsed:0,lostAt:null,visible:false};
  }else setupIntelligence(s,{identificationLocations:10},random);
}
export function lobbyCommand(s,p,c,random=randomInt){
  if(c.act==='return'){
    requireRule(p.subject===s.host&&s.phase==='finished','Only the host can reopen a finished lobby.');
    s.phase='lobby';s.epoch++;s.createdAt=s.now;
    s.revealed=null;
    if(s.selectionsLocked){
      const eligible=Array.from({length:s.rules.seats},(_,slot)=>slot).filter(slot=>uniqueSelections(s,slot));
      s.killerSlot=eligible.length?eligible[random(eligible.length)]:s.killerSlot;
      prepareHq(s,random);
    }else if(s.killerSlot!==undefined){
      delete s.killerSlot;
      prepareHq(s,random);
      // A previous Killer and Degen may have worn different variants of the
      // same character. Resolve collisions after the next round's side draw.
      const claimed=new Set();
      for(const player of [...s.players].sort((a,b)=>Number(a.bot)-Number(b.bot))){
        if(hqKiller(s,player)||!player.character)continue;
        if(claimed.has(player.character)){
          player.character=player.bot?ROSTER.find(c=>!s.players.some(p=>!hqKiller(s,p)&&p.character===c.id)).id:null;
          if(player.bot)player.name=ROSTER.find(c=>c.id===player.character).name;
        }
        if(player.character)claimed.add(player.character);
      }
    }
    for(const player of s.players){player.ready=player.bot;delete player.role;}
    return;
  }
  requireRule(s.phase==='lobby','The match has already started.');
  if(c.act==='fillBots'||c.act==='removeBots'){
    requireRule(s.host===p.subject,'Only the host can manage bots.',403);
    if(c.act==='removeBots')s.players=s.players.filter(other=>!other.bot);
    else{
      while(s.players.length<s.rules.seats){
        const bot={subject:'bot:'+randomUUID(),id:randomUUID(),bot:true,ready:true};
        s.players.push(bot);
        if(s.killerSlot!==undefined)prepareHq(s,random);
        const available=ROSTER.filter(c=>!s.players.some(other=>sameSide(s,bot,other)&&other.character===c.id));
        const chosen=s.killerSlot!==undefined?available[random(available.length)]:available[0];
        Object.assign(bot,{name:chosen.name,character:chosen.id});
      }
    }
    if(s.selectionsLocked)applySelections(s,random);
    return;
  }
  if(c.act==='choose'){
    requireRule(!s.selectionsLocked,'Character selection is locked. Use the Degen List before joining.');
    requireRule(characterIds.has(c.character),'Choose a roster character.');
    const occupant=s.players.find(other=>other!==p&&sameSide(s,p,other)&&other.character===c.character);
    requireRule(!occupant||occupant.bot,'Character already selected.');
    const previous=p.character;
    p.character=c.character;p.ready=false;
    if(occupant){
      const replacement=ROSTER.find(c=>c.id===previous)??ROSTER.find(c=>!s.players.some(other=>sameSide(s,p,other)&&other.character===c.id));
      Object.assign(occupant,{character:replacement.id,name:replacement.name});
    }
  }else if(c.act==='ready'){
    requireRule(p.character,'Equip your Degen in the Degen List and rejoin.');
    p.ready=Boolean(c.ready);
  }else if(c.act==='start'){
    requireRule(s.host===p.subject,'Only the host can start.');
    requireRule(s.players.length===s.rules.seats&&s.players.every(other=>other.ready&&other.character&&connected(s,other)),'Six connected and ready players are required.');
    if(s.selectionsLocked)requireRule(uniqueSelections(s,s.killerSlot),'The equipped Degens conflict. Rejoin with different selections.');
    beginMatch(s,random);
  }else requireRule(false,'Unknown lobby action.');
}
export function input(s,p,c){
  if(s.phase!=='active'||!alive(p))return false;
  if(!Number.isSafeInteger(c.seq)||c.seq<=p.inputSeq)return false;
  if(![c.x,c.z,c.yaw].every(finite)||Math.abs(c.x)>1||Math.abs(c.z)>1||Math.abs(c.yaw)>1e5||(!finite(c.aim)&&c.aim!==null))return false;
  p.inputSeq=c.seq;p.inputAt=s.now;
  p.input={x:c.x,z:c.z,yaw:c.yaw,sprint:c.sprint===true,aim:c.aim===null?null:Math.atan2(Math.sin(c.aim),Math.cos(c.aim))};
  return true;
}
export function paceFor(s,p,sprint){
  const r=s.rules;
  if(!canMove(p))return 0;
  if(p.health==='DOWN')return r.walk*r.crawl*kitPace(s,p)*perkValue(s,p,'movement',1,{sprint:false});
  const phase=movementMultiplier(s,p);
  return (sprint?r.sprint:r.walk)*phase*(p.hp===1?r.injured:1)*kitPace(s,p)*perkValue(s,p,'movement',1,{sprint});
}
export function coordinates(s,p,c,dt,sprint){
  const divisor=Math.max(1,Math.hypot(c.x,c.z));
  const x=(c.x*Math.cos(c.yaw)-c.z*Math.sin(c.yaw))/divisor;
  const z=(-c.x*Math.sin(c.yaw)-c.z*Math.cos(c.yaw))/divisor;
  const pace=paceFor(s,p,sprint);
  const dx=x*pace*dt,dz=z*pace*dt;
  if(!blocked(s,p,p.x+dx,p.z)&&kitStep(s,p,p.x+dx,p.z))p.x+=dx;
  if(!blocked(s,p,p.x,p.z+dz)&&kitStep(s,p,p.x,p.z+dz))p.z+=dz;
  if(Math.abs(dx)+Math.abs(dz)>.0005)p.facing=Math.atan2(x,z);
}
function setPhase(s,value){
  if(s.outcome||s.phase!=='active')return;
  s.outcome=value;s.revealed=s.players.find(p=>p.role==='Killer').id;
  s.lockdownAt=s.now;
  s.deadline=Math.min(s.startedAt+s.rules.absolute,s.now+s.rules.allowance[value]);
  s.lighting=value==='survivor'?1:2;
  for(const p of s.players){
    emitPerkEvent(s,p,'phase',{outcome:value});
    if(['KNOCKED OUT','REVIVABLE','REVIVING'].includes(p.health))eliminate(s,p,'Afterhours closed');
    if(['identify','secondary'].includes(p.action?.kind))p.action=null;
  }
}
function startBlackoutLockdown(s){
  if(s.fullAt!==null||!fullPower(s))return;
  s.fullAt=s.now;s.lockdownAt=s.now;s.outcome='blackout';s.contracted=true;s.lighting=2;
  s.afterOpen=false;
  // A running tunnel window closes on its original clock. Control Room
  // shutdown prevents scheduling another window, even after an override.
  for(const p of s.players){
    emitPerkEvent(s,p,'phase',{outcome:'blackout'});
    if(p.action?.kind==='secondary')cancel(s,p);
  }
}
function worldEvent(s,type,p,extra={}){
  const noise=type==='step'||type==='prey'?perkValue(s,p,'noise',1,{event:type}):1;
  if(noise<=0)return;
  s.events.push({id:++s.eventId,t:s.now,type,where:location(p),...extra,...(noise!==1&&{noise})});
  emitPerkEvent(s,p,type);
  if(s.events.length>80)s.events.shift();
}
function placeDrops(s,p){
  p.inventory.forEach((item,i)=>{
    if(item){s.items.push({...item,...location(p)});p.inventory[i]=null;}
  });
}
function eliminate(s,p,why){
  if(!alive(p))return;
  uncarry(s,p);cancel(s,p);p.health='DEAD';p.hp=0;p.until=null;p.action=null;p.attack=null;p.flash=false;p.cause=why;
  placeDrops(s,p);
  emitPerkEvent(s,p,'eliminate',{cause:why});
}
export function status(s,p,key,owner=null){
  if(!Object.hasOwn(s.rules.status,key)||!alive(p))return false;
  if(key==='PROTECTED'&&(!owner||owner===p||!standing(owner)))return false;
  const duration=perkValue(s,p,'statusDuration',s.rules.status[key],{status:key});
  if(duration<=0)return false;
  p.status[key]={until:s.now+duration,owner:owner?.id??null};
  emitPerkEvent(s,p,'status',{status:key});
  if(['STUNNED','CRIPPLED'].includes(key))cancel(s,p);
  return true;
}
export function damage(s,p,why,allowProtection=true,forcedDown=false){
  if(!standing(p)||p.role!=='Survivor')return false;
  if(allowProtection&&protectHit(s,p))return false;
  if(allowProtection&&p.status.PROTECTED){
    const protector=s.players.find(p2=>p2.id===p.status.PROTECTED.owner);
    if(protector!==p&&standing(protector)&&near(s,p,protector,4)){
      delete p.status.PROTECTED;
      return damage(s,protector,'Intercepted injury',false,forcedDown);
    }
  }
  const amount=forcedDown?p.hp:Math.round(perkValue(s,p,'damage',1,{cause:why}));
  if(!amount)return false;
  p.hp=Math.max(0,p.hp-amount);uncarry(s,p);cancel(s,p);worldEvent(s,'hit',p);
  if(p.hp===1){p.health='INJURED';return true;}
  p.downs++;
  if(p.downs>2)eliminate(s,p,why);
  else{
    p.health='DOWN';p.until=s.now+perkValue(s,p,'downDuration',p.downs===1?s.rules.firstDown:s.rules.secondDown);p.flash=false;
    worldEvent(s,'down',p);
  }
  return true;
}
function recover(s,p,secondary){
  uncarry(s,p);p.hp=Math.round(perkValue(s,p,'reviveHP',1,{secondary}));p.health=p.hp===2?'HEALTHY':'INJURED';p.until=null;p.lastChance=secondary||p.lastChance;
  message(s,p,secondary?'Last Chance · recovered in Afterhours':'Field revival complete');
  worldEvent(s,'revive',p);
}
function cancel(s,p,voluntary=false){
  const action=p.action;
  if(p.skillCheck){
    if(voluntary)failSkill(s,p);
    p.skillCheck=null;
  }
  p.nextSkill=null;
  if(action?.kind==='secondary'){
    const recipient=actor(s,action.id);
    if(recipient?.health==='REVIVING')recipient.health='REVIVABLE';
  }
  if(['override','pickLock'].includes(action?.kind)&&s.gates[action.id]?.by===p.id){
    const gate=s.gates[action.id];gate.state='closed';gate.until=null;gate.by=null;
  }
  if(p.kit)p.kit.repairStacks=0;
  p.action=null;
}
export function upgradeInventory(s){
  if(s.rules.inventory===RULES.inventory)return false;
  s.rules={...s.rules,inventory:RULES.inventory};
  for(const p of s.players){
    if(!p.inventory?.length)continue;
    const index=p.inventory[p.selected]?p.selected:p.inventory.findIndex(Boolean);
    const kept=p.inventory[index]??null;
    if(s.phase==='active'||s.phase==='loading'){
      p.inventory.forEach((item,slot)=>{
        if(item&&slot!==index)s.items.push({...item,...location(p)});
      });
      if(p.action?.itemId){
        if(p.action.itemId===kept?.id)p.action.slot=0;
        else cancel(s,p);
      }
    }
    p.inventory=[kept];
    p.selected=0;
  }
  return true;
}
const actor=(s,id)=>s.players.find(p=>p.id===id);
const free=p=>p.inventory.findIndex(x=>!x);
function start(s,p,kind,id,duration,extra={}){
  cancel(s,p,true);
  if(!canAct(p))return;
  emitPerkEvent(s,p,'interactionStart',{kind});
  const speed=perkValue(s,p,'interactionSpeed',kitWork(s,p,kind),{kind});
  p.action={kind,id,start:s.now,end:duration===null?null:s.now+duration/speed,...extra};
  if(s.rules.blackout&&kind==='repair'&&p.role==='Survivor')p.nextSkill=nextSkillAt(s,Math.random,p);
}
export const exitReady=(s,id)=>fullPower(s)&&(id==='A'||s.outcome==='survivor');
export function hatchMode(s,p,h){
  if(!s.rules.blackout||!near(s,p,h))return null;
  if(h.egress)return p.floor==='B1'?'emergency':null;
  if(s.kitWorld?.locks.tunnels)return null;
  if(s.tunnel.state==='open'&&s.now<s.tunnel.until&&
    (!h.door||roomOpen(s,h.door)))return 'travel';
  if(s.tunnel.state==='locked'&&p.role==='Survivor')return 'override';
  return null;
}
export function hatchAvailable(s,p,h){
  if(s.rules.blackout)return hatchMode(s,p,h)==='travel';
  if(!near(s,p,h))return false;
  if(p.floor==='B1')return !h.egress||s.contracted;
  return !h.egress&&!s.contracted&&circuit(s,'control')&&(!h.door||roomOpen(s,h.door));
}
export function gateControl(p,t){
  if(t?.axis==='x')return {...t,x:t.x+(p.x<t.x?-.47:.47)};
  if(t?.axis==='z')return {...t,z:t.z+(p.z<t.z?-.47:.47)};
  return t;
}
function gateAction(s,p,t,mode){
  const gate=s.gates[t.id];
  requireRule(gate&&near(s,p,t,1.94),'Move to the gate control.');
  requireRule(!s.contracted||s.rules.blackout,'Evacuation has released this gate.');
  requireRule(['open','closed'].includes(gate.state),'Gate is already moving.');
  if(mode==='override'||mode==='pickLock'){
    requireRule(gate.state==='closed','This gate is already open.');
    const slot=mode==='pickLock'?p.inventory.findIndex(item=>item?.type==='lockpick'):-1;
    requireRule(mode!=='pickLock'||slot>=0,'A Lockpick is required.');
    const duration=mode==='pickLock'?s.rules.lockpick:s.rules.override;
    start(s,p,mode,t.id,duration,{slot,itemId:p.inventory[slot]?.id});
    gate.state='override';gate.by=p.id;gate.until=p.action.end;
  }else{
    gate.state=gate.state==='open'?'closing':'opening';gate.until=s.now+perkValue(s,p,'doorDuration',s.rules.gate,{kind:'gate'});
    worldEvent(s,'gate',t);
  }
}
function useCharge(s,p,slot) {
  const item=p.inventory[slot];
  emitPerkEvent(s,p,'itemUse',{item:item.type});
  if((item.uses??1)>1)item.uses--;
  else p.inventory[slot]=null;
}
function doUse(s,p,c){
  const slot=Number.isInteger(c.slot)?c.slot:p.selected;
  requireRule(slot>=0&&slot<p.inventory.length,'Invalid slot.');
  const item=p.inventory[slot];requireRule(item,'Inventory slot is empty.');
  if(consumeKitItem(s,p,item)){useCharge(s,p,slot);return;}
  if(item.type==='flashlight'){p.flash=!p.flash;worldEvent(s,'flash',p);return;}
  const recipient=c.target?actor(s,c.target):p;
  if(item.type==='tiltJuice'){
    p.stamina=staminaMax(s,p);p.exhausted=false;useCharge(s,p,slot);return;
  }
  if(item.type==='healthPack'){
    requireRule(standing(recipient)&&recipient.hp===1&&near(s,p,recipient,s.rules.equipmentReach),'Target must be injured and in reach.');
    start(s,p,'heal',recipient.id,s.rules.healthPack,{slot,itemId:item.id});return;
  }
  requireRule(false,'Use this item through the nearby interaction or equipment panel.');
}
function placeTrap(s,p,c){
  requireRule(p.role==='Killer'&&Object.hasOwn(TRAPS,c.trap),'Only the Killer can use a valid trap.');
  requireRule(s.now>=(p.cooldowns.trap??0),'Trap placement is cooling down.');
  requireRule(s.traps.filter(t=>t.owner===p.id).length<s.rules.trapLimit,'Active trap limit reached.');
  const yaw=p.aim;
  const trap={x:p.x+Math.sin(yaw)*.75,z:p.z+Math.cos(yaw)*.75,floor:p.floor};
  const type=TRAPS[c.trap];
  if(type.container){
    const box=target('loot',c.id,p.floor);
    requireRule(near(s,p,box)&&!s.loot[box.id].searched&&!s.loot[box.id].burn&&!s.loot[box.id].kitTrap,'Select an unopened, uncompromised case.');
    Object.assign(trap,location(box),{container:box.id});
  }else{
    requireRule(!blocked(s,p,trap.x,trap.z),'There is no clear placement here.');
    requireRule(![...SPAWNS,...HATCHES.map(h=>({...h,floor:p.floor})),...STATIC_TARGETS.filter(t=>['repair','extract','gate'].includes(t.kind))]
      .some(t=>t.floor===p.floor&&distance(t,trap)<1.36),'This is a protected route or interaction area.');
  }
  requireRule(!s.traps.some(t=>t.floor===trap.floor&&distance(t,trap)<1.7),'A trap already covers this location.');
  s.traps.push({...trap,id:randomUUID(),type:c.trap,owner:p.id,arm:s.now+s.rules.trapArm,expires:s.now+s.rules.trapLife,detected:new Set([p.id])});
  p.cooldowns.trap=s.now+s.rules.trapCooldown;
}
export function attackCooldown(s,p,attack){
  const speed=p.character==='wildcard'&&v6(s)?tuning(s).specialistSpeed:1;
  return perkValue(s,p,'cooldown',attack.cooldown/speed,{ability:'attack'});
}
function launchAttack(s,p,id,yaw){
  requireRule(p.role==='Killer'&&(s.rules.blackout||s.outcome),'Direct attacks become available at Lockdown.');
  requireRule(s.now>=(p.cooldowns.attack??0)&&!p.attack,'Direct attack is cooling down.');
  const attack=s.rules.blackout?attackFor(s,p):{cooldown:s.rules.attackCooldown,windup:s.rules.attackTelegraph};
  requireRule((id===undefined||id===attack.id)&&(!s.rules.blackout||['melee','projectile'].includes(attack.delivery)),
    'Attack is unavailable.');
  p.cooldowns.attack=s.now+attackCooldown(s,p,attack);
  emitPerkEvent(s,p,'ability',{ability:'attack'});
  cancel(s,p,true);
  p.attack={...location(p),yaw:finite(yaw)?Math.atan2(Math.sin(yaw),Math.cos(yaw)):p.aim,at:s.now,hitAt:s.now+attack.windup,
    ...(s.rules.blackout&&{id:attack.id,delivery:attack.delivery,range:attack.range,width:attack.width,
      animation:attack.animation,fx:attack.fx})};
  worldEvent(s,'telegraph',p);
}
function setNote(s,p,value){
  requireRule(owns(p,'notepad')&&!known(p,'SILENCED'),'A usable Notepad is required.');
  const text=noteText(value);
  requireRule(text,'Write a note first.');
  requireRule(s.notes.length<45,'Note limit reached.');
  s.notes.push({...location(p),id:randomUUID(),text});
}
export function command(s,p,c){
  requireRule(c&&typeof c.act==='string','Invalid command.',400);
  if(s.phase==='lobby'||s.phase==='finished')return lobbyCommand(s,p,c);
  requireRule(s.phase==='active'&&alive(p),'This player is not active.');
  if(c.act==='cancel'){
    if(p.kit?.carry)uncarry(s,p);
    if(p.kit?.crouch&&!p.kit.leap)p.kit.crouch=null;
    cancel(s,p,true);return;
  }
  if(c.act==='kit')return useKit(s,p,c,kitHooks);
  if(c.act==='kitCounter')return kitCounter(s,p,c,kitHooks);
  if(c.act==='yell')return kitYell(s,p,kitHooks);
  if(c.act==='skillCheck'){
    requireRule(s.rules.blackout&&canAct(p)&&p.role==='Survivor'&&['repair','restoreCut'].includes(p.action?.kind)&&
      p.skillCheck?.id===c.id&&typeof c.id==='string'&&p.skillCheck.expires>s.now,
    'DØNT SLIP has expired or already resolved.');
    if(p.action.kind==='restoreCut'){
      const id=p.action.id;
      s.generators[id].progress=s.rules.repair;
      s.generators[id].sabotaged=false;
      delete s.kitWorld.cut[id];
      cancel(s,p);worldEvent(s,'power',GENERATORS[id]);
      return;
    }
    p.skillCheck=null;
    if(p.kit&&p.character==='opportunist')p.kit.repairStacks=Math.min(2,(p.kit.repairStacks??0)+1);
    p.nextSkill=nextSkillAt(s,Math.random,p);
    return;
  }
  if(c.act==='slot'){
    requireRule(Number.isInteger(c.slot)&&c.slot>=0&&c.slot<p.inventory.length,'Invalid slot.');
    p.selected=c.slot;return;
  }
  if(c.act==='walkie'){
    requireRule((standing(p)||p.health==='DOWN')&&owns(p,'walkie')&&!known(p,'SILENCED'),'A usable Walkie is required.');
    requireRule((p.cooldowns.radio??0)<=s.now,'Wait before sending again.');
    const text=noteText(c.text);requireRule(text,'Write a message first.');
    p.cooldowns.radio=s.now+1.4;
    for(const other of s.players)if(alive(other)&&owns(other,'walkie')&&!known(other,'SILENCED'))message(s,other,`Walkie · ${p.name}: ${text}`);
    return;
  }
  requireRule(canAct(p)&&!p.kit?.crouch,'Your current state prevents that interaction.');
  if(c.act==='flash'){
    requireRule(s.rules.blackout||owns(p,'flashlight'),'Find a Flashlight first.');
    p.flash=!p.flash;worldEvent(s,'flash',p);return;
  }
  if(c.act==='use')return doUse(s,p,c);
  if(c.act==='note')return setNote(s,p,c.text);
  if(c.act==='drop'||c.act==='transfer'){
    const slot=c.slot??p.selected;
    requireRule(Number.isInteger(slot)&&slot>=0&&slot<p.inventory.length&&p.inventory[slot],'Inventory slot is empty.');
    const item=p.inventory[slot];
    if(c.act==='transfer'){
      const other=actor(s,c.target);
      requireRule((!item.survivorOnly||other?.role==='Survivor')&&other!==p&&standing(other)&&near(s,p,other,s.rules.equipmentReach),'No eligible recipient in reach.');
      const slot=free(other);
      requireRule(slot>=0,'Recipient is already holding an item.');
      other.inventory[slot]=item;message(s,other,`Received ${ITEMS[item.type]}`);
    }else s.items.push({...item,...location(p)});
    p.inventory[slot]=null;
    if(!s.rules.blackout&&!owns(p,'flashlight'))p.flash=false;
    return;
  }
  if(c.act==='attack')return launchAttack(s,p,c.id,c.yaw);
  if(c.act==='trap')return placeTrap(s,p,c);
  if(c.act==='detect'){
    start(s,p,'detect',null,s.rules.trapDetection);return;
  }
  if(c.act==='disarm'){
    const trap=s.traps.find(t=>t.id===c.id&&t.detected.has(p.id));
    requireRule(near(s,p,trap),'No detected trap in reach.');
    start(s,p,'disarm',trap.id,s.rules.trapDisarm);return;
  }
  if(c.act==='pickup'){
    const item=s.items.find(t=>t.id===c.id);
    const slot=free(p);
    requireRule((!item?.survivorOnly||p.role==='Survivor')&&near(s,p,item),'Loot is unavailable.');
    requireRule(slot>=0,'Use, drop, or give away your held item first.');
    const {floor,x,z,...inventoryItem}=item;
    p.inventory[slot]=inventoryItem;s.items=s.items.filter(t=>t!==item);
    emitPerkEvent(s,p,'itemPickup',{item:item.type});
    const picked=p.inventory[slot];
    if(picked&&!picked.perkAdjusted){
      const charges=Math.round(perkValue(s,p,'itemCharges',picked.uses??1,{item:picked.type}));
      if(charges!== (picked.uses??1)){picked.uses=charges;picked.perkAdjusted=true;}
    }
    message(s,p,`Picked up ${ITEMS[item.type]}`);worldEvent(s,'loot',p);return;
  }
  if(c.act==='revive'){
    const subject=actor(s,c.id);
    requireRule(subject?.role==='Survivor'&&p.role==='Survivor'&&near(s,p,subject,s.rules.equipmentReach),'No eligible teammate in reach.');
    requireRule(!s.players.some(other=>other!==p&&other.action?.id===subject.id&&['field','secondary'].includes(other.action.kind)),'A teammate is already assisting.');
    if(subject.health==='DOWN'&&!subject.kit?.carriedBy)start(s,p,'field',subject.id,s.rules.fieldRevive);
    else if(subject.health==='REVIVABLE'&&canRecoverAfterhours(s)&&
      (s.rules.blackout?subject.recoveryRemaining>0:s.now<subject.until)){
      start(s,p,'secondary',subject.id,s.rules.secondaryRevive);subject.health='REVIVING';
    }else requireRule(false,'Secondary rescue is unavailable.');
    return;
  }
  if(c.act==='sabotage'){
    const gen=target('repair',c.id,p.floor);
    requireRule(p.role==='Killer'&&!s.outcome&&near(s,p,gen,2.0)&&powered(s,c.id)&&!protectedGenerator(s,c.id)&&s.now>=(p.cooldowns.sabotage??0),'Sabotage is currently unavailable.');
    start(s,p,'sabotage',c.id,s.rules.sabotage);return;
  }
  if(c.act==='ability'){
    requireRule(!v6(s),'Use the assigned role kit.');
    const box=target('loot',c.id,p.floor);
    requireRule(ABILITIES[p.character]?.active?.action==='ignite'&&near(s,p,box)&&!s.loot[box.id].burn&&s.now>=(p.cooldowns.signature??0),'No eligible case in reach.');
    start(s,p,'ignite',box.id,s.rules.signatureWindup);return;
  }
  if(c.act==='submit'){
    requireRule(!s.rules.blackout&&!s.outcome&&!p.submitted&&roomOpen(s,'office')&&near(s,p,TERMINAL)&&s.players.some(other=>other.character===c.suspect),'No valid identification submission is available.');
    start(s,p,'identify','identification',s.rules.identify,{suspect:c.suspect});return;
  }
  requireRule(c.act==='interact','Unknown gameplay action.');
  const raw=target(c.kind,c.id,p.floor);
  const t=raw?.kind==='gate'?gateControl(p,raw):raw;
  requireRule(near(s,p,t,t?.kind==='repair'?2.0:t?.kind==='gate'?1.94:s.rules.reach),'Interaction is out of reach.');
  if(p.action?.id===t.id&&p.action.kind===t.kind){cancel(s,p,true);return;}
  switch(t.kind){
    case 'repair':
      if(s.kitWorld?.cut[t.id]){
        requireRule(p.role==='Survivor'&&p.floor===t.floor&&p.x!=null,'A Survivor must restore this generator.');
        start(s,p,'restoreCut',t.id,null);
        p.skillCheck=newSkill(s,t.id,Math.random);
        break;
      }
      requireRule(!powered(s,t.id),'This generator is online.');
      requireRule(s.players.filter(p=>p.action?.kind==='repair'&&p.action.id===t.id).length<s.rules.repairContributors,'All repair positions are occupied.');
      start(s,p,'repair',t.id,null);break;
    case 'extract':
      requireRule(p.role==='Survivor'&&exitReady(s,t.id),'Extraction is unavailable.');
      if(s.exits[t.id].open){satisfyEscape(s,p,t);break;}
      requireRule(s.players.filter(p=>p.action?.kind==='extract'&&p.action.id===t.id).length<s.rules.extractionContributors,'All extraction positions are occupied.');
      start(s,p,'extract',t.id,null);break;
    case 'loot':
      requireRule(!s.loot[t.id].searched&&!s.loot[t.id].burn,'This supply case is exhausted.');
      start(s,p,'loot',t.id,s.rules.lootSearch);break;
    case 'clue': {
      requireRule(!s.rules.blackout,'Identification is inactive in BLACKØUT.');
      const record=s.intelligence[t.room];
      requireRule(roomOpen(s,t.room)&&!record.found&&!record.exhausted.includes(t.index),'This intelligence point is unavailable.');
      start(s,p,'clue',t.id,s.rules.intelligence);break;
    }
    case 'hatch':
      if(s.rules.blackout){
        const mode=hatchMode(s,p,t);
        requireRule(mode,'This tunnel entrance is locked.');
        const duration={travel:s.rules.transition,override:s.rules.tunnelOverride,emergency:s.rules.emergencyRelease};
        start(s,p,'hatch',t.id,duration[mode],{mode});break;
      }
      requireRule(hatchAvailable(s,p,t),'This hatch is unavailable.');
      start(s,p,'hatch',t.id,s.rules.transition);break;
    case 'gate': gateAction(s,p,t,c.mode);break;
    case 'switch':
      requireRule(!s.rules.blackout&&roomOpen(s,'control'),'The lighting switch is unavailable.');
      start(s,p,'switch',t.id,.65);break;
    case 'tunnelSwitch':
      requireRule(s.rules.blackout&&!s.kitWorld?.locks.tunnels&&roomOpen(s,'control')&&['available','overridden'].includes(s.tunnel.state),
        'The tunnel switch is unavailable.');
      start(s,p,'tunnelSwitch',t.id,.65);break;
    case 'afterOverride':
      requireRule(s.rules.blackout&&s.contracted&&!s.afterOpen&&p.role==='Survivor'&&!insideAfterhours(p),
        'An active Degen must override from outside Afterhours.');
      start(s,p,'afterOverride',t.id,s.rules.afterhoursOverride);break;
    default: requireRule(false,'Use the confidential terminal to select a suspect.');
  }
}
function satisfyEscape(s,p,t){
  if(standing(p)&&p.role==='Survivor'&&s.exits[t.id].open&&exitReady(s,t.id)&&near(s,p,t,1)){
    uncarry(s,p);p.health='ESCAPED';p.action=null;p.flash=false;p.inventory.fill(null);p.vx=p.vz=0;
    message(s,p,`Escaped through ${t.id}`);worldEvent(s,'escape',p);
  }
}
function spendTrap(s,t,p){
  s.traps=s.traps.filter(trap=>trap!==t);
  const behavior=TRAPS[t.type],source=actor(s,t.owner);
  if(behavior.damage)damage(s,p,'Trap damage');
  if(behavior.status)status(s,p,behavior.status,source);
  worldEvent(s,'trap',p);
  message(s,p,behavior.damage?'Damaged by a trap':`Trap applied ${behavior.status}`);
}
function actionTarget(s,a,p){
  if(['heal','field','secondary'].includes(a.kind))return actor(s,a.id);
  if(a.kind==='disarm')return s.traps.find(t=>t.id===a.id);
  const key={restoreCut:'repair',sabotage:'repair',ignite:'loot',override:'gate',pickLock:'gate'}[a.kind]??a.kind;
  const t=target(key,a.id,p.floor);
  return key==='gate'?gateControl(p,t):t;
}
function complete(s,p,a,t){
  p.action=null;
  emitPerkEvent(s,p,'interactionComplete',{kind:a.kind});
  switch(a.kind){
    case 'loot': {
      const box=s.loot[a.id];
      if(box.searched||box.burn)break;
      box.searched=true;
      openedKitCrate(s,p,t,box,kitHooks);
      const trap=s.traps.find(tr=>tr.container===a.id&&tr.arm<=s.now&&tr.owner!==p.id);
      if(trap)spendTrap(s,trap,p);
      if(box.item){
        s.items.push({...box.item,crate:a.id,...location(t)});box.item=null;
        message(s,p,'Supply case opened · loot revealed');
      }else message(s,p,'Supply case was empty');
      worldEvent(s,'loot',t);break;
    }
    case 'clue': {
      const record=s.intelligence[t.room];
      if(!roomOpen(s,t.room)||record.found||record.exhausted.includes(t.index))break;
      record.exhausted.push(t.index);
      if(t.index===record.secret){
        record.found=true;
        for(const other of s.players)if(alive(other)&&roomAt(other.floor,other.x,other.z)===t.room){
          other.intelligence.push({room:t.room,candidates:[...record.candidates]});message(s,other,'Intelligence received');
        }
      }else message(s,p,'No intelligence here');
      break;
    }
    case 'identify': {
      if(p.submitted||s.outcome||!roomOpen(s,'office'))break;
      p.submitted=true;
      const correct=p.role==='Survivor'&&s.players.some(other=>other.role==='Killer'&&other.character===a.suspect);
      s.submissions.set(p.id,{survivor:p.role==='Survivor',correct});
      message(s,p,'SUBMISSION RECEIVED');
      const votes=[...s.submissions.values()].filter(v=>v.survivor);
      if(votes.filter(v=>v.correct).length>=s.rules.majority)setPhase(s,'survivor');
      else if(votes.filter(v=>!v.correct).length>=s.rules.majority)setPhase(s,'killer');
      break;
    }
    case 'hatch':
      if(a.mode==='override'&&hatchMode(s,p,t)==='override'){
        s.tunnel={state:'overridden',until:null};worldEvent(s,'tunnelOverride',t);doorNotice(s,p,'A Degen overrode a tunnel entrance',kitHooks);
      }else if(hatchAvailable(s,p,t)||(a.mode==='emergency'&&hatchMode(s,p,t)==='emergency')){
        uncarry(s,p);p.floor=p.floor==='L0'?'B1':'L0';p.x=t.x;p.z=t.z;p.input=readyState();
        if(p.floor==='B1')doorNotice(s,p,'A Survivor entered the tunnels',kitHooks);
        recordInteraction(s,p,t,'Operated hatch');
        worldEvent(s,'hatch',p);
      }
      break;
    case 'tunnelSwitch':
      if(roomOpen(s,'control')&&['available','overridden'].includes(s.tunnel.state)){
        s.tunnel={state:'open',until:s.now+perkValue(s,p,'tunnelDuration',s.rules.tunnelOpenTime,{kind:a.kind})};worldEvent(s,'switch',t);
      }
      break;
    case 'afterOverride':
      if(s.contracted&&!s.afterOpen&&p.role==='Survivor'&&!insideAfterhours(p)){
        s.afterOpen=true;worldEvent(s,'afterOverride',t);doorNotice(s,p,'A Degen overrode AFTERHØURS',kitHooks);
      }
      break;
    case 'switch':
      if(roomOpen(s,'control')){s.lighting=s.lighting===3?(s.outcome==='survivor'?1:s.outcome==='killer'?2:0):3;worldEvent(s,'switch',t);}
      break;
    case 'sabotage':
      if(!s.outcome&&powered(s,a.id)&&!protectedGenerator(s,a.id)){
        Object.assign(s.generators[a.id],{progress:0,sabotaged:true});
        p.cooldowns.sabotage=s.now+s.rules.sabotageCooldown;worldEvent(s,'power',t);
        generatorSabotaged(s,p,a.id,kitHooks);
      }
      break;
    case 'override':case 'pickLock': {
      const gate=s.gates[a.id];
      if(gate.by!==p.id||s.contracted&&!s.rules.blackout)break;
      if(a.kind==='pickLock'){
        if(p.inventory[a.slot]?.id!==a.itemId){gate.state='closed';gate.by=null;gate.until=null;break;}
        useCharge(s,p,a.slot);
      }
      gate.state='opening';gate.until=s.now+perkValue(s,p,'doorDuration',s.rules.gate,{kind:a.kind});gate.by=null;worldEvent(s,'gate',t);
      break;
    }
    case 'heal':
      if(p.inventory[a.slot]?.id===a.itemId&&heal(s,t))useCharge(s,p,a.slot);
      break;
    case 'field': if(t.health==='DOWN')recover(s,t,false);break;
    case 'secondary':
      if(canRecoverAfterhours(s)&&['REVIVABLE','REVIVING'].includes(t.health))recover(s,t,true);
      break;
    case 'detect':{
      let found=false;
      for(const trap of s.traps)if(near(s,p,trap,3.1)){trap.detected.add(p.id);found=true;}
      message(s,p,found?'Trap detected nearby':'No trap detected within reach');break;
    }
    case 'disarm':
      if(t){s.traps=s.traps.filter(candidate=>candidate!==t);message(s,p,'Trap disarmed');}break;
    case 'ignite':
      if(!s.loot[a.id].burn){
        s.loot[a.id].burn=s.now;s.loot[a.id].searched=true;s.loot[a.id].item=null;
        s.traps=s.traps.filter(trap=>trap.container!==a.id);
        p.cooldowns.signature=s.now+s.rules.signatureCooldown;worldEvent(s,'fire',t);
      }break;
  }
}
const staminaMax=(s,p)=>s.rules.stamina*(known(p,'EXHAUSTED')?.5:1);
function movePlayer(s,p,dt){
  const movement=s.now-p.inputAt<s.rules.inputTimeout?p.input:readyState();
  const moving=Math.hypot(movement.x,movement.z)>.05&&canMove(p);
  const max=staminaMax(s,p);
  p.stamina=Math.min(p.stamina,max);
  if(p.exhausted&&p.stamina>=Math.min(max,s.rules.exhaustThreshold))p.exhausted=false;
  const sprint=moving&&standing(p)&&movement.sprint&&!p.exhausted&&p.stamina>0;
  if(sprint){
    p.stamina=Math.max(0,p.stamina-s.rules.drain*dt);p.spentAt=s.now;
    if(!p.stamina)p.exhausted=true;
  }else if(s.now-p.spentAt>=s.rules.refillDelay)p.stamina=Math.min(max,p.stamina+s.rules.refill*dt);
  const x=p.x,z=p.z;
  if(moving){
    if(p.action)cancel(s,p,true);
    coordinates(s,p,movement,dt,sprint);
  }
  p.vx=(p.x-x)/dt;p.vz=(p.z-z)/dt;
  p.stepDistance+=Math.hypot(p.x-x,p.z-z);
  if(p.stepDistance>=(sprint?.92:p.health==='DOWN'?.44:.70)){
    p.stepDistance=0;
    const surface=stepSurface(p.floor,p.x,p.z);
    if(!quiet(s,p))worldEvent(s,'step',p,{player:p.id,surface,pitch:sprint?1.15:p.health==='DOWN'?.72:p.health==='INJURED'?.88:1});
  }
  p.aim=movement.aim??p.facing;
}
function processAttack(s,p){
  const a=p.attack;
  if(!a||a.hitAt>s.now)return;
  p.attack=null;
  if(!standing(p)||known(p,'STUNNED')||p.floor!==a.floor)return;
  const definition=s.rules.blackout?attackFor(s,p):null;
  if(definition&&(definition.id!==a.id||!canAct(p)))return;
  if(v6(s)&&definition?.delivery==='projectile'){basicProjectile(s,p,a);return;}
  const origin=definition?.delivery==='melee'?p:a;
  const range=definition?.range??s.rules.attackRange,width=definition?.width??s.rules.attackWidth;
  const dx=Math.sin(a.yaw),dz=Math.cos(a.yaw),r=s.rules;
  const hits=s.players.filter(v=>{
    if(v.role!=='Survivor'||v.floor!==a.floor||!(r.blackout?standing(v):v.health==='INJURED'))return false;
    const x=v.x-origin.x,z=v.z-origin.z,along=x*dx+z*dz;
    return along>=0&&along<=range&&Math.abs(x*dz-z*dx)<=width&&
      (definition?.delivery!=='melee'||distance(origin,v)<=range)&&lineClear(s,origin,v);
  });
  hits.sort((a,b)=>distance(origin,a)-distance(origin,b));
  if(hits[0]&&damage(s,hits[0],'Basic attack')){
    if(definition?.status&&standing(hits[0]))status(s,hits[0],definition.status,p);
    kitAttackHit(s,p,hits[0],kitHooks);
  }
  worldEvent(s,hits.length?'strike':'miss',origin,{sound:definition?.sound});
}
function failSkill(s,p){
  const check=p.skillCheck;
  if(!check)return;
  p.skillCheck=null;p.nextSkill=nextSkillAt(s,Math.random,p);
  const id=check.generator,record=s.generators[id],at=GENERATORS[id];
  if(p.kit){
    record.borrowed=false;
    if(p.character==='delinquent')record.progress=Math.max(0,record.progress-tuning(s).missedProgressSeconds);
    for(const other of s.players)if(other.role==='Killer'&&other.character==='opportunist'&&other.kit){
      other.kit.marker.failed={label:'DØNT SLIP missed · '+areaAt(at.floor,at.x,at.z),until:s.now+tuning(s).brief};
    }
  }
  if(powered(s,id))return;
  record.tallies=(record.tallies??0)+1;
  record.shockUntil=s.now+s.rules.staticShockDuration;
  const active=s.players.filter(other=>other.role==='Survivor'&&standing(other)&&other.action?.kind==='repair'&&other.action.id===id);
  if(record.tallies<s.rules.overloadTallyThreshold){
    for(const other of active)message(s,other,'STATIC SHØCK');
    worldEvent(s,'staticShock',at,{generator:id,recipients:active.map(other=>other.id)});
    return;
  }
  record.tallies=0;record.progress=0;
  for(const other of s.players){
    if(other.action?.kind==='repair'&&other.action.id===id)cancel(s,other);
  }
  for(const other of active){
    message(s,other,'ØVERLØAD');
    for(let hit=0;hit<s.rules.overloadDamage&&standing(other);hit++)damage(s,other,'Generator Øverload',v6(s));
  }
  worldEvent(s,'overload',at,{generator:id,recipients:active.map(other=>other.id)});
}
function tickSkill(s,p){
  if(p.role!=='Survivor'||!['repair','restoreCut'].includes(p.action?.kind))return;
  if(p.skillCheck){
    if(s.now+1e-6>=p.skillCheck.expires){
      const restore=p.action.kind==='restoreCut';
      failSkill(s,p);
      if(restore)cancel(s,p);
    }
    return;
  }
  if(p.nextSkill!==null&&s.now>=p.nextSkill&&s.now>=(s.generators[p.action.id].shockUntil??0)){
    p.skillCheck=newSkill(s,p.action.id,Math.random);
  }
}
function contribution(s,id,kind){
  const group=kind==='repair'?s.generators:s.exits;
  const at=target(kind,id);
  const r=s.rules,record=group[id],max=kind==='repair'?r.repair:r.extraction;
  if(record.progress>=max)return;
  if(kind==='extract'&&!exitReady(s,id))return;
  const eligible=p=>standing(p)&&(kind==='repair'||p.role==='Survivor')&&inArea(s,p,at);
  if(!s.players.some(eligible)){record.progress=0;return;}
  if(kind==='repair'&&s.now<(record.shockUntil??0))return;
  const limit=kind==='repair'?r.repairContributors:r.extractionContributors;
  const working=s.players.filter(p=>eligible(p)&&canAct(p)&&p.action?.kind===kind&&p.action.id===id).slice(0,limit);
  const count=working.length;
  const average=count?working.reduce((sum,p)=>{
    const speed=perkValue(s,p,'interactionSpeed',kitWork(s,p,kind),{kind});
    return sum+(kind==='repair'?perkValue(s,p,'generatorSpeed',speed,{kind}):speed);
  },0)/count:1;
  const rate=kind==='repair'&&r.blackout?(r.repairCooperation[count]??count)*r.repairRate*average:count;
  record.progress=Math.min(max,record.progress+rate*s.dt+Number(rate>0)*1e-9);
  if(record.progress>=max){
    if(kind==='extract')record.open=true;
    else{record.sabotaged=false;record.borrowed=false;}
    worldEvent(s,kind==='repair'?'power':'exit',at);
    for(const p of s.players)if(p.action?.kind===kind&&p.action.id===id)cancel(s,p);
  }
}
export function canRecoverAfterhours(s){
  return circuit(s,'after')&&(s.rules.blackout?(!s.contracted||s.afterOpen):!s.outcome);
}

function progressBlackoutHealth(s,p){
  if(p.health==='DOWN'&&s.now>=p.until){
    if(p.downs>1)eliminate(s,p,'Field recovery expired');
    else{
      Object.assign(p,RECOVERY,{health:'INCAPACITATED',until:null,recoveryRemaining:s.rules.recoveryLock,vx:0,vz:0});
      message(s,p,'Transferred to AFTERHØURS');
    }
    return;
  }
  if(!afterhoursPatient(p)||!canRecoverAfterhours(s))return;
  p.recoveryRemaining=Math.max(0,p.recoveryRemaining-s.dt);
  if(p.recoveryRemaining>1e-6||p.health==='REVIVING')return;
  if(p.health==='INCAPACITATED'){
    p.health='REVIVABLE';p.recoveryRemaining=s.rules.recoveryWindow;
  }else eliminate(s,p,'Afterhours recovery expired');
}
function progressHealth(s,p){
  if(s.rules.blackout)return progressBlackoutHealth(s,p);
  if(p.health==='DOWN'&&s.now>=p.until){
    if(p.downs>1||s.outcome)eliminate(s,p,'Field recovery expired');
    else{
      Object.assign(p,RECOVERY,{health:'KNOCKED OUT',until:s.now+s.rules.recoveryLock,vx:0,vz:0});
      message(s,p,'Transferred to Afterhours');
    }
  }else if(p.health==='KNOCKED OUT'&&s.now>=p.until){
    p.health='REVIVABLE';p.until+=s.rules.recoveryWindow;
  }else if(['REVIVABLE','REVIVING'].includes(p.health)&&s.now>=p.until){
    const active=s.players.some(other=>other.action?.kind==='secondary'&&other.action.id===p.id&&other.action.start<p.until&&canAct(other)&&near(s,other,p,s.rules.equipmentReach)&&!s.outcome&&circuit(s,'after'));
    if(!active)eliminate(s,p,'Afterhours recovery expired');
  }
}
export function tick(s,now,dt=s.rules.step){
  s.now=now;s.dt=dt;
  if(s.phase==='loading'&&now>=s.startAt){
    s.phase='active';
    for(const p of s.players)emitPerkEvent(s,p,'phase',{outcome:null});
    if(v6(s))s.revealed=s.players.find(p=>p.role==='Killer').id;
  }
  if(s.phase!=='active')return;
  if(s.rules.blackout){
    if(s.tunnel.state==='open'&&now>=s.tunnel.until)s.tunnel={state:'locked',until:null};
    startBlackoutLockdown(s);
  }else if(s.fullAt===null&&fullPower(s))s.fullAt=now;
  if(!s.rules.blackout&&!s.outcome&&now>=Math.min(s.startedAt+s.rules.natural,s.fullAt===null?Infinity:s.fullAt+s.rules.grace))setPhase(s,'killer');
  if(!s.rules.blackout&&!s.contracted&&now>=Math.min(s.startedAt+s.rules.natural,s.fullAt===null?Infinity:s.fullAt+s.rules.grace)){
    s.contracted=true;
    for(const g of Object.values(s.gates))Object.assign(g,{state:'open',until:null,by:null});
  }
  if(now>=s.deadline){
    for(const p of s.players)if(p.role==='Survivor')eliminate(s,p,'Lockout');
    return finish(s);
  }
  if(s.players.some(p=>p.bot)){
    if(s.players.every(p=>p.bot||now-p.seenAt>s.rules.reconnect)){
      for(const p of s.players)if(p.role==='Survivor')eliminate(s,p,'Connection grace expired');
      return finish(s);
    }
    if(s.players.some(p=>!p.bot&&now-p.seenAt<3))advanceBots(s,input,command,paceFor);
  }
  for(const gate of Object.values(s.gates)){
    if(gate.until!==null&&gate.until<=now){
      if(gate.state==='opening'){gate.state='open';gate.until=null;}
      if(gate.state==='closing'){gate.state='closed';gate.until=null;}
    }
  }
  for(const p of s.players){
    if(!p.bot&&alive(p)&&now-p.seenAt>s.rules.reconnect)eliminate(s,p,'Connection grace expired');
    if(!alive(p))continue;
    applyKitDeaths(s,p,kitHooks);
    expireEffects(s,p);
    movePlayer(s,p,dt);
    const a=p.action;
    if(a&&['kit','kitCounter'].includes(a.kind)){
      if(!canAct(p))cancel(s,p);
      else if(now>=a.end){
        p.action=null;
        try{
          if(a.kind==='kit')useKit(s,p,a.cast,kitHooks,true);
          else kitCounter(s,p,a.cast,kitHooks,true);
        }catch(error){
          if(!(error instanceof GameError))throw error;
          message(s,p,error.message);
        }
      }
    }else if(a){
      const t=actionTarget(s,a,p);
      const valid=canAct(p)&&(a.kind==='detect'||near(s,p,t,['repair','sabotage','restoreCut'].includes(a.kind)?2.0:['heal','field','secondary'].includes(a.kind)?s.rules.equipmentReach:['override','pickLock'].includes(a.kind)?1.94:s.rules.reach));
      if(!valid||a.kind==='secondary'&&!canRecoverAfterhours(s)||a.kind==='extract'&&!exitReady(s,a.id)||
        a.kind==='hatch'&&s.rules.blackout&&hatchMode(s,p,t)!==a.mode)cancel(s,p);
      else if(a.end!==null&&now>=a.end)complete(s,p,a,t);
    }
    if(s.rules.blackout)tickSkill(s,p);
    processAttack(s,p);
    progressHealth(s,p);
  }
  advanceKits(s,kitHooks);
  if(s.rules.blackout){
    const killer=s.players.find(p=>p.role==='Killer');
    const survivors=s.players.filter(p=>p.role==='Survivor');
    if(!s.outcome&&!fullPower(s)&&survivors.length===s.rules.seats-1&&survivors.every(afterhoursPatient)){
      return finish(s,'Killer','All Degens incapacitated in AFTERHØURS');
    }
    advanceChase(s,killer,survivors);
    for(const p of survivors){
      p.paranoia=paranoia(s,killer,p);
      if(p.health!=='INJURED')p.preyAt=null;
      else if(p.preyAt===null||now>=p.preyAt){
        if(p.preyAt!==null&&!quiet(s,p))worldEvent(s,'prey',p,{player:p.id,variant:1+randomInt(3)});
        p.preyAt=now+s.rules.preyMinInterval+Math.random()*(s.rules.preyMaxInterval-s.rules.preyMinInterval);
      }
    }
  }
  for(const id of Object.keys(s.generators))contribution(s,id,'repair');
  for(const id of Object.keys(s.exits))contribution(s,id,'extract');
  if(s.rules.blackout)startBlackoutLockdown(s);
  else if(s.fullAt===null&&fullPower(s))s.fullAt=now;
  for(const p of s.players)if(standing(p)&&p.role==='Survivor'){
    for(const id of Object.keys(EXITS))if(s.exits[id].open)satisfyEscape(s,p,{...EXITS[id],id});
    const trap=s.traps.find(t=>!t.container&&t.arm<=now&&t.expires>now&&t.floor===p.floor&&distance(t,p)<=s.rules.trapRadius&&lineClear(s,p,t));
    if(trap&&standing(p))spendTrap(s,trap,p);
  }
  s.traps=s.traps.filter(t=>t.expires>now);
  if(!s.rules.blackout&&!s.outcome&&s.players.filter(p=>p.role==='Survivor'&&p.health==='DEAD').length>=s.rules.deathTrigger)setPhase(s,'killer');
  if(s.players.filter(p=>p.role==='Survivor').every(p=>!alive(p)))finish(s);
}
function finish(s,winner,reason){
  s.phase='finished';s.endedAt=s.now;
  if(s.rules.blackout){
    s.winner=winner??(s.players.some(p=>p.role==='Survivor'&&p.health==='ESCAPED')?'Survivors':'Killer');
    s.endReason=reason??(s.now>=s.deadline?'Match time limit':'Match resolved');
    s.tunnel.until=null;
  }
  for(const p of s.players){cancel(s,p);p.attack=null;p.input=readyState();p.paranoia=false;p.preyAt=null;}
}

export function quiet(s,p){
  return p.kit&&(p.kit.phantomUntil>s.now||p.character==='ghost'&&p.role==='Survivor'&&inDarkness(s,p));
}

function heal(s,p){
  if(!standing(p)||p.hp!==1)return false;
  const amount=Math.round(perkValue(s,p,'healing',1));
  if(!amount)return false;
  p.hp=Math.min(2,p.hp+amount);p.health=p.hp===2?'HEALTHY':'INJURED';worldEvent(s,'heal',p);
  return true;
}

const kitHooks={
  start, message, event:worldEvent, damage,
  down:(s,p,why)=>damage(s,p,why,true,true),
  heal,
  effect(s,p,key,duration,owner,source){
    if(key==='BLINDED'&&s.kitWorld?.fields.some(f=>f.kind==='afterglow'&&p.role==='Survivor'&&near(s,f,p,f.radius)))duration*=tuning(s).blindResistance;
    if(setEffect(s,p,key,duration,owner,source)&&['STUNNED','SHOOK'].includes(key))cancel(s,p);
  },
};

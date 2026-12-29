import { perkValue } from '../shared/perk-effects.js';
import { activeKitView, visibleDecoys, visibleKitObjects, v6 } from './kits.js';
import { effectSources } from './kit-effects.js';
import { ITEMS, ABILITIES, FINISHED_STATES, CIRCUITS } from '../shared/config.js';
import { STATIC_TARGETS, GATES, GENERATORS, ROOMS, distance, lineClear, areaAt, circuit, powered, protectedGenerator, quadrantAt,
  roomOpen, illuminated, visibleTo as visible } from '../shared/world.js';
import { attackCooldown, publicLobby, gateControl, hatchAvailable, hatchMode, exitReady, canRecoverAfterhours, quiet } from './match.js';
import { afterhoursPatient, attackFor, insideAfterhours, movementMultiplier } from './blackout.js';

const standing=p=>p.hp>0&&!FINISHED_STATES.includes(p.health);
const equipped=(p,t)=>p.inventory.some(item=>item?.type===t);
const floorPosition=p=>({x:p.x,z:p.z,floor:p.floor});
const castMotion={crateIgnite:'sam_burn_container',fiveFingers:'search',shutUp:'search',locationServices:'aim_throw',
  doubleDose:'mix_throw',inhibitor:'mix_throw',molotoxic:'mix_throw',vandalize:'repair',quadrantBlackout:'switch'};
function presentedAction(s,p,own){
  const a=p.action;
  if(!a)return null;
  const motion=a.kind==='kit'?castMotion[a.id]??'switch':a.kind==='kitCounter'?'repair':undefined;
  if(own)return {kind:a.kind,id:a.id,start:a.start,end:a.end,mode:a.mode,...(motion&&{motion}),
    ...(s.rules.blackout&&a.kind==='repair'&&{tallies:s.generators[a.id].tallies??0,
      tallyLimit:s.rules.overloadTallyThreshold,shockUntil:s.generators[a.id].shockUntil??null}),
    progress:a.kind==='repair'?s.generators[a.id].progress/s.rules.repair:a.kind==='extract'?s.exits[a.id].progress/s.rules.extraction:undefined};
  const kind={sabotage:'repair',disarm:'loot',detect:'loot',identify:'switch'}[a.kind]??a.kind;
  return {kind,start:a.start,end:a.end,...(motion&&{motion})};
}
function appContext(s,p){
  const choices=[];
  const push=(where,data,range=s.rules.reach)=>{if(where&&where.floor===p.floor&&distance(p,where)<=range&&lineClear(s,p,where))choices.push({...data,d:distance(p,where)});};
  for(const t of STATIC_TARGETS){
    if(t.floor!==p.floor)continue;
    const ui={id:t.id,kind:t.kind,act:'interact',label:t.label};
    switch(t.kind){
      case 'repair':
        if(!powered(s,t.id))push(t,{...ui,label:s.kitWorld?.cut?.[t.id]?'Restore quadrant access':`Repair ${t.label}`},2.0);
        else if(p.role==='Killer'&&!s.outcome&&!protectedGenerator(s,t.id))push(t,{...ui,act:'sabotage',label:`Sabotage ${t.label}`},2.0);
        break;
      case 'loot':{
        const box=s.loot[t.id];
        const extra=p.role==='Killer'&&!box.searched&&!box.burn;
        if(!box.searched&&!box.burn)push(t,{...ui,label:'Search supply case',canCompromise:extra});
        if(!v6(s)&&p.character==='firestarter'&&!box.burn)push(t,{...ui,act:'ability',label:'Ignite supply case',alternate:true});
        break;
      }
      case 'clue': {
        if(s.rules.blackout)break;
        const entry=s.intelligence[t.room];
        if(roomOpen(s,t.room)&&!entry.found&&!entry.exhausted.includes(t.index))push(t,{...ui,label:`Inspect ${t.label.toLowerCase()}`});break;
      }
      case 'identify': if(!s.rules.blackout&&roomOpen(s,'office')&&!p.submitted&&!s.outcome)push(t,{...ui,act:'submit',label:'Submit identification'});break;
      case 'switch': if(!s.rules.blackout&&roomOpen(s,'control'))push(t,{...ui,label:'Change emergency lighting'});break;
      case 'tunnelSwitch':
        if(s.rules.blackout&&!s.kitWorld?.locks.tunnels&&roomOpen(s,'control')&&['available','overridden'].includes(s.tunnel.state))
          push(t,{...ui,label:'Open tunnels · '+s.rules.tunnelOpenTime+' s'});
        break;
      case 'afterOverride':
        if(s.rules.blackout&&s.contracted&&!s.afterOpen&&p.role==='Survivor'&&!insideAfterhours(p))push(t,ui);
        break;
      case 'extract':
        if(p.role==='Survivor'&&exitReady(s,t.id))push(t,{...ui,label:`${s.exits[t.id].open?'Enter':'Open'} Escape ${t.id}`});break;
      case 'hatch': {
        const mode=hatchMode(s,p,t);
        if(hatchAvailable(s,p,t))push(t,{...ui,label:p.floor==='B1'?'Ascend to HQ':'Enter Underbelly'});
        else if(mode==='override')push(t,{...ui,label:'Tunnel Øverride'});
        else if(mode==='emergency')push(t,{...ui,label:'Manual emergency release'});
        break;
      }
      case 'gate': {
        const gate=s.gates[t.id];
        const control=gateControl(p,t);
        if((!s.contracted||s.rules.blackout)&&['open','closed'].includes(gate.state)){
          push(control,{...ui,label:gate.state==='open'?'Close service gate':'Open service gate',gate:gate.state},1.94);
          if(gate.state==='closed')push(control,{...ui,label:'Manual override',mode:'override',alternate:true},1.94);
          if(gate.state==='closed'&&equipped(p,'lockpick'))push(control,{...ui,label:'Use Lockpick',mode:'pickLock',alternate:true},1.94);
        }
        break;
      }
    }
  }
  if(p.inventory.includes(null)){
    for(const item of s.items)if(!item.survivorOnly||p.role==='Survivor')push(item,{id:item.id,act:'pickup',label:`Pick up ${ITEMS[item.type]}`});
  }
  for(const t of s.traps)if(t.detected.has(p.id))push(t,{id:t.id,act:'disarm',label:'Disarm detected trap'});
  for(const teammate of s.players){
    if(teammate===p)continue;
    if(s.rules.blackout&&!visible(s,p,teammate))continue;
    if(p.role==='Survivor'&&teammate.role==='Survivor'&&
      (teammate.health==='DOWN'||teammate.health==='REVIVABLE'&&(!s.rules.blackout||canRecoverAfterhours(s)))){
      push(teammate,{id:teammate.id,act:'revive',label:teammate.health==='DOWN'?'Field revival':'Afterhours revival'},s.rules.equipmentReach);
    }
    const healthSlot=p.inventory.findIndex(item=>item?.type==='healthPack');
    if(healthSlot>=0&&teammate.hp===1&&standing(teammate)){
      push(teammate,{act:'use',target:teammate.id,slot:healthSlot,label:'Heal nearby player',alternate:true},s.rules.equipmentReach);
    }
  }
  return choices.sort((a,b)=>Number(Boolean(a.alternate))-Number(Boolean(b.alternate))||a.d-b.d||Number(b.act==='pickup')-Number(a.act==='pickup')).slice(0,9)
    .map(({d,...rest})=>rest);
}
function anonymousPatches(s,p,seen){
  const patches=[];
  for(const emitter of s.players){
    if(emitter===p||seen.has(emitter.id)||!standing(emitter)||emitter.floor!==p.floor||!emitter.flash||emitter.status.BLINDED)continue;
    const dx=Math.sin(emitter.aim),dz=Math.cos(emitter.aim);
    let patch;
    for(let k=1;k<=s.rules.flashRange;k++){
      const point={x:emitter.x+dx*k,z:emitter.z+dz*k,floor:emitter.floor};
      if(!lineClear(s,emitter,point))break;
      if(k>2&&visible(s,p,point))patch=point;
    }
    if(patch)patches.push({x:Math.round(patch.x*1.5)/1.5,z:Math.round(patch.z*1.5)/1.5});
  }
  return patches;
}
function projectWorldLocks(s,p){
  const {locks,cut,released,permits,barricades}=s.kitWorld;
  const range=s.rules.flashRange+2;
  const rangeToRoom=id=>{
    const room=ROOMS.find(r=>r.id===id)?.rect;
    if(!room||p.floor!=='L0')return Infinity;
    return Math.hypot(Math.max(0,room.x1-p.x,p.x-room.x2),Math.max(0,room.z1-p.z,p.z-room.z2));
  };
  const nearby=(table,project=value=>value)=>Object.fromEntries(Object.entries(table)
    .filter(([room])=>rangeToRoom(room)<=range).map(([room,value])=>[room,project(value)]));
  const localQuadrants=new Set([-range,0,range].flatMap(dx=>[-range,0,range].map(dz=>quadrantAt(p.x+dx,p.z+dz))));
  return {locks:nearby(locks,({due})=>({due})),released:nearby(released),permits:nearby(permits),
    cut:p.floor==='L0'?Object.fromEntries(Object.entries(cut).filter(([id])=>localQuadrants.has(id))):{},
    barricades:Object.fromEntries(Object.entries(barricades).filter(([,door])=>door.floor===p.floor&&distance(p,door)<=range)
      .map(([id,{x,z,room}])=>[id,{x,z,room}]))};
}
export function view(s,p,options={}){
  const lobby=publicLobby(s,p);
  if(s.phase==='lobby')return {...lobby,preview:options.fast===true};
  if(s.phase==='loading'&&(s.killerSlot!==undefined||v6(s))){
    return {...lobby,blackout:Boolean(s.rules.blackout),preview:options.fast===true};
  }
  const killer=s.rules.blackout&&s.players.find(player=>player.id===s.revealed);
  const reveal=killer?{blackout:true,revealed:s.revealed,killer:{id:killer.id,name:killer.name,character:killer.character}}:{};
  if(s.phase==='loading')return {...lobby,...reveal,role:p.role,preview:options.fast===true};
  if(s.phase==='finished')return {
    ...lobby,...reveal,role:p.role,endedAt:s.endedAt,began:s.startedAt,outcome:s.outcome,winner:s.winner,endReason:s.endReason,
    results:s.players.map(v=>({id:v.id,name:v.name,character:v.character,role:v.role,health:v.health,cause:v.cause})),
  };
  const finished=FINISHED_STATES.includes(p.health);
  if(finished)return {code:s.code,phase:s.phase,now:s.now,meId:p.id,matchId:s.matchId,me:{health:p.health,role:p.role},
    ...reveal,deadline:s.deadline,outcome:s.outcome};
  // Every live entity is explicitly projected for the requesting guest.
  const viewable=s.players.filter(entity=>entity!==p&&!FINISHED_STATES.includes(entity.health)&&visible(s,p,entity));
  const seen=new Set(viewable.map(v=>v.id));
  const tracked=s.players.filter(other=>Object.values(effectSources(other.status?.TRACKED)).some(effect=>effect.owner===p.id&&effect.until>s.now)&&!FINISHED_STATES.includes(other.health)&&
      other.floor===p.floor&&(v6(s)||!s.rules.blackout||seen.has(other.id)))
    .map(other=>({id:other.id,x:Math.round(other.x),z:Math.round(other.z)}));
  const projectActor=v=>{
    const phase=(s.rules.blackout||s.outcome)&&v.id===s.revealed;
    return {id:v.id,character:v.character,skin:v.loadout?.skin,...floorPosition(v),vx:v.vx,vz:v.vz,facing:v.facing,aim:v.aim,
      health:v.kit?.fake?'DOWN':v.health,carried:!!v.kit?.carriedBy,carrying:!!v.kit?.carry,
      crouch:!!v.kit?.crouch,leaping:!!v.kit?.leap,flash:v.flash&&!v.status.BLINDED,action:presentedAction(s,v,false),attack:v.attack, revealed:Boolean(phase)};
  };
  const events=s.events.flatMap(e=>{
    if(e.t<s.now-2||p.floor!==e.where.floor||e.player===p.id&&e.type!=='prey')return [];
    const dist=distance(p,e.where);
    if(dist>13*(e.noise??1)||['step','prey'].includes(e.type)&&dist>8*(e.noise??1))return [];
    const own=e.type==='prey'&&e.player===p.id;
    const clear=own||e.recipients?.includes(p.id)||visible(s,p,e.where);
    const place=clear&&!own?{x:Math.round(e.where.x*2)/2,z:Math.round(e.where.z*2)/2}:null;
    return [{id:e.id,type:e.type,clear,place,strength:(e.type==='prey'&&!clear ? .28 : Math.max(.08,1-dist/14))*(e.noise??1),
      sound:e.sound,variant:e.variant,
      generator:clear&&e.generator?e.generator:undefined,
      surface:e.type==='step'&&clear?e.surface:undefined,pitch:e.type==='step'?e.pitch:undefined}];
  });
  const kit=activeKitView(s,p),worldLocks=kit?projectWorldLocks(s,p):null;
  const deadline=s.rules.blackout?null:Math.min(s.startedAt+s.rules.natural,s.fullAt===null?Infinity:s.fullAt+s.rules.grace);
  const patient=s.rules.blackout&&afterhoursPatient(p);
  const chase=p.role==='Killer'&&p.chase;
  const attack=p.role==='Killer'&&s.rules.blackout?attackFor(s,p):null;
  return {
    code:s.code, phase:s.phase, matchId:s.matchId,now:s.now,startedAt:s.startedAt,
    deadline:s.deadline,contractionAt:deadline,graceAt:s.fullAt===null||s.outcome?null:deadline,
    contracted:s.contracted,outcome:s.outcome,revealed:s.revealed,lighting:s.lighting,
    ...reveal,
    ...(s.rules.blackout&&{
      quadrants:Object.fromEntries(Object.keys(GENERATORS).map(id=>[id,powered(s,id)])),
      tunnel:{...s.tunnel,...(s.kitWorld?.locks.tunnels&&{abilityLocked:true})},afterOpen:s.afterOpen,
    }),
    preview:options.fast===true,
    roster:s.players.map(v=>({id:v.id,character:v.character})),
    me:{
      id:p.id,character:p.character,role:p.role,...floorPosition(p),area:areaAt(p.floor,p.x,p.z),
      ...(kit&&{kit:kit.kit,kitMarkers:kit.markers,kitStock:kit.charges,compound:kit.compound,crouch:kit.crouch,leaping:!!p.kit?.leap,carrying:kit.carrying,carried:kit.carried,fakeDown:kit.fake,muffled:kit.muffled,kitSpeed:kit.speed,quiet:!!quiet(s,p)}),
      loadout:p.loadout?{skin:p.loadout.skin,minor:p.loadout.minor,major:p.loadout.major}:null,
      movementPerk:perkValue(s,p,'movement',1,{sprint:false}),
      sprintPerk:perkValue(s,p,'movement',1,{sprint:true}),
      hp:p.hp,health:p.health,facing:p.facing,aim:p.aim,vx:p.vx,vz:p.vz,flash:p.flash&&!p.status.BLINDED,flashOn:p.flash,
      stamina:p.stamina,staminaMax:s.rules.stamina*(p.status.EXHAUSTED?.5:1),exhausted:p.exhausted,
      until:p.until,lastChance:p.lastChance,downCount:p.downs,
      ...(s.rules.blackout&&{
        illuminated:illuminated(s,p),speedMultiplier:movementMultiplier(s,p),flashlightEquipped:true,
        basicAttack:attack?{...attack,cooldown:attackCooldown(s,p,attack)}:null,skillCheck:p.skillCheck&&{...p.skillCheck,size:s.rules.skillCheckIndicatorSize},
        paranoia:p.role==='Survivor'&&p.paranoia,paranoiaInterval:s.rules.paranoiaAudioInterval,
        afterhoursLocked:insideAfterhours(p)&&s.contracted&&!s.afterOpen,
        afterhours:patient?{remaining:p.recoveryRemaining,paused:!canRecoverAfterhours(s),locked:s.contracted&&!s.afterOpen}:null,
        chase:chase?{elapsed:chase.elapsed,visible:chase.visible,grace:chase.lostAt===null?null:Math.max(0,s.rules.chaseGrace-s.now+chase.lostAt),
          cap:s.rules.chaseMultipliers.at(-1),progress:chase.elapsed/(s.rules.chaseStep*(s.rules.chaseMultipliers.length-1))}:null,
      }),
      status:Object.fromEntries(Object.entries(p.status).map(([key,v])=>[key,v.until])),
      ack:p.inputSeq,action:presentedAction(s,p,true),attack:p.attack,
      inventory:p.inventory.map(item=>item&&{...item,label:ITEMS[item.type]}),selected:p.selected,cooldowns:{...p.cooldowns},
      intelligence:p.intelligence,submitted:p.submitted,messages:p.messages,ability:ABILITIES[p.character]??null,
    },
    ...(kit&&{
      kitTargets:kit.targets,kitObjects:visibleKitObjects(s,p),
      worldLocks,
    }),
    actors:[...viewable.map(projectActor),...visibleDecoys(s,p)],tracked,beamPatches:s.rules.blackout?[]:anonymousPatches(s,p,seen),
    generators:Object.fromEntries(Object.entries(s.generators).map(([id,v])=>[id,{
      progress:v.progress/s.rules.repair,online:powered(s,id),protected:protectedGenerator(s,id),sabotaged:v.sabotaged,
    }])),
    circuits:Object.fromEntries(Object.keys(CIRCUITS).map(id=>[id,circuit(s,id)])),
    rooms:Object.fromEntries(Object.keys(CIRCUITS).map(id=>[id,roomOpen(kit?{...s,kitWorld:worldLocks}:s,id)])),
    exits:Object.fromEntries(Object.entries(s.exits).map(([id,v])=>[id,{eligible:exitReady(s,id),open:v.open,progress:exitReady(s,id)?v.progress/s.rules.extraction:0}])),
    gates:p.floor==='B1'?GATES.filter(g=>distance(g,p)<12&&lineClear(s,p,gateControl(p,g))).map(g=>({id:g.id,...s.gates[g.id],by:undefined})):[],
    contacts:standing(p)?[...(kit?.contacts??[]),...appContext(s,p)]:[],
    loot:STATIC_TARGETS.filter(t=>t.kind==='loot'&&visible(s,p,t)).map(t=>({id:t.id,burn:s.loot[t.id].burn,searched:s.loot[t.id].searched})),
    items:s.items.filter(item=>visible(s,p,item)).map(({id,type,x,z})=>({id,type,x,z})),
    notes:p.status.SILENCED?[]:s.notes.filter(n=>n.floor===p.floor&&distance(n,p)<1.65&&lineClear(s,p,n)).map(({id,text})=>({id,text})),
    traps:s.traps.filter(t=>t.detected.has(p.id)&&visible(s,p,t)).map(({id,x,z,type,arm})=>({id,x,z,type,armed:arm<=s.now})),
    events,
  };
}

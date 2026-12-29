import { perkValue } from '../shared/perk-effects.js';
import { emitPerkEvent } from './perks.js';
import { requireRule } from '../../../../server/lobby.js';
import { kitFor, rosterById } from '../shared/roster.js';
import { APPROVED_KIT as A, DEV_KIT } from '../shared/kit-tuning.js';
import { FINISHED_STATES } from '../shared/config.js';
import { GENERATORS, HATCHES, ROOMS, STATIC_TARGETS, blocked, distance, inDarkness, lineClear, point, quadrantAt, roomAt, roomOpen, visibleTo } from '../shared/world.js';
import { setEffect, removeEffect, effectSources } from './kit-effects.js';

export const v6 = s=>s.rules?.kitVersion===6;
export const tuning = s=>s.rules.kitTuning??DEV_KIT;
const standing=p=>p?.hp>0&&!FINISHED_STATES.includes(p.health);
const survivor=p=>p.role==='Survivor';
const actor=(s,id)=>s.players.find(p=>p.id===id);
const at=p=>point(p.x,p.z,p.floor);
const here=p=>roomAt(p.floor,p.x,p.z);
const near=(s,p,target,reach=s.rules.reach)=>target&&p.floor===target.floor&&distance(p,target)<=reach&&lineClear(s,p,target);
const empty=p=>p.inventory.findIndex(item=>!item);
const same=(p,target)=>target&&p.floor===target.floor;
const atEntrance=(s,p,target)=>same(p,target)&&distance(p,target)<=tuning(s).doorReach;
const validate=(test,text='Select a valid nearby target.')=>requireRule(test,text);
const doors=ROOMS.flatMap(room=>room.entries.map(([x,z],i)=>({id:room.id+':'+i,room:room.id,label:room.name+' entry '+(i+1),...point(x,z)})));
const findDoor=id=>doors.find(d=>d.id===id);
const site=(id,floor)=>STATIC_TARGETS.find(t=>t.id===id&&t.floor===floor);
const glowColor=s=>{
  const colors=tuning(s).neonPalette;
  return colors[Math.floor(Math.random()*colors.length)];
};
const uid=()=>crypto.randomUUID();
const source=(type,id)=>type+':'+id;
const marker=(s,p,kind,data)=>{p.kit.marker[kind]={...data,until:s.now+(data.lifetime??tuning(s).brief)};};

export function initializeKits(s,killer,random){
  if(!v6(s))return;
  s.kitWorld={fields:[],projectiles:[],locks:{},permits:{},released:{},barricades:{},cut:{},interacted:{},
    sigils:STATIC_TARGETS.filter(t=>t.kind==='loot'&&t.id.endsWith(':2')).map(t=>({
      ...at(t),id:'sigil:'+t.room,kind:'sigil',room:t.room,owner:null,destroyed:false,
    }))};
  for(const p of s.players)p.kit={marker:{},charges:null,used:{},links:[],cooldowns:{},until:0};
  // Independent seeded case assignments, leaving the ordinary loot distribution alone.
  const cases=Object.values(s.loot);
  const pick=(indices)=>indices.splice(random(indices.length),1)[0];
  const remaining=cases.map((_,i)=>i),d=tuning(s);
  if(killer.character==='toxicologist')for(let i=0;i<d.antidoteCrates&&remaining.length;i++)cases[pick(remaining)].antidote=true;
  for(const p of s.players.filter(p=>survivor(p)&&p.character==='toxicologist')){
    for(let i=0;i<d.compoundCrates&&remaining.length;i++)cases[pick(remaining)].compound=p.id;
  }
  for(const box of cases)box.original=box.item?.type??null;
}
function cooldown(skill){return skill.group??skill.id;}
function used(s,p,skill){
  p.kit.cooldowns[cooldown(skill)]=s.now+perkValue(s,p,'cooldown',skill.cooldown??tuning(s).cooldown,{ability:skill.id});
  emitPerkEvent(s,p,'ability',{ability:skill.id});
}
function field(s,p,kind,target,extras={}){
  const record={...at(target),id:uid(),owner:p.id,kind,created:s.now,expires:s.now+tuning(s).trapLifetime,
    radius:tuning(s).fieldRadius,seen:{},...extras};
  record.expires=s.now+perkValue(s,p,'abilityDuration',record.expires-s.now,{kind});
  s.kitWorld.fields.push(record);
  return record;
}
function capacity(s,p){
  validate(s.kitWorld.fields.filter(f=>f.owner===p.id).length<tuning(s).maxOwned,'Active ability limit reached.');
}
function launch(s,p,kind,target,extras={}){
  const dx=target.x-p.x,dz=target.z-p.z,d=Math.hypot(dx,dz);
  validate(d>.1,'Aim away from your position.');
  s.kitWorld.projectiles.push({id:uid(),owner:p.id,...at(p),kind,dx:dx/d,dz:dz/d,remaining:d,...extras});
}
function aimed(s,p,command,range=tuning(s).throwDistance){
  const position=command.position;
  if(position){
    validate(Number.isFinite(position.x)&&Number.isFinite(position.z),'Invalid aim.');
    const target=point(position.x,position.z,p.floor);
    validate(distance(p,target)<=range+.001,'Target is out of range.');
    return target;
  }
  return point(p.x+Math.sin(p.aim)*range,p.z+Math.cos(p.aim)*range,p.floor);
}
const sigil=(s,id)=>s.kitWorld.sigils.find(x=>x.id===id&&!x.destroyed);
function crate(s,p,id){
  const target=site(id,p.floor),box=s.loot[id];
  validate(box&&near(s,p,target),'No eligible crate in reach.');
  return {target,box};
}
function gen(s,p,id){
  const target=GENERATORS[id];
  validate(near(s,p,target,2),'No eligible generator in reach.');
  return {target,record:s.generators[id]};
}
function roomChoice(s,p,id){
  const room=ROOMS.find(room=>room.id===id);
  validate(room&&p.floor==='L0','Select a room on L0.');
  return room;
}
function localDoor(s,p,id){
  const door=findDoor(id);
  validate(near(s,p,door,tuning(s).doorReach),'Move closer to a room entrance.');
  return door;
}
function floorLight(s,p,target,kind,life,radius,color){
  return field(s,p,kind,target,{expires:s.now+life,radius,color,light:true});
}
function fire(s,p,target){return floorLight(s,p,target,'fire',A.fireLife,tuning(s).fieldRadius,0xf49a48);}
function statuses(target,key){return Boolean(target.status[key]);}
function cure(p){delete p.status.OVERDOSE;}
function applyOverdose(s,p,owner){
  if(survivor(p)&&standing(p)&&!statuses(p,'OVERDOSE'))setEffect(s,p,'OVERDOSE',A.overdoseTime,owner,'overdose');
}
function removeField(s,id){
  const f=s.kitWorld.fields.find(f=>f.id===id);
  if(!f)return;
  for(const p of s.players){
    for(const effect of ['BOUND','EXHAUSTED','TRACKED','SHROUDED','NEON'])removeEffect(p,effect,id);
    if(p.kit?.links.includes(id))p.kit.links=p.kit.links.filter(x=>x!==id);
  }
  s.kitWorld.fields=s.kitWorld.fields.filter(f=>f.id!==id);
}
function breakSigil(s,site){
  site.destroyed=true;
  for(const f of s.kitWorld.fields.filter(f=>f.sigil===site.id))removeField(s,f.id);
}
function applyLight(s,p,t,kind){
  validate(p.kit.charges,'Find a GLØWSTICK in a crate first.');
  const color=p.kit.charges.color;
  if(kind==='glow')launch(s,p,'glowThrow',t,{color});
  else floorLight(s,p,t,kind,tuning(s).neonLife,tuning(s).fieldRadius,color);
  if(--p.kit.charges.count<=0)p.kit.charges=null;
  else p.kit.charges.color=glowColor(s);
}
function intoChannel(s,p,skill,command,h,duration=tuning(s).channel){
  h.start(s,p,'kit',skill.id,duration,{cast:command});
  return false;
}

const abilities = {
  distortion(s,p,c){
    const t=sigil(s,c.target);
    validate(near(s,p,t),'Find a nearby sigil.');
    validate(!s.kitWorld.fields.some(f=>f.sigil===t.id),'This sigil is already bonded.');
    field(s,p,'aura',t,{sigil:t.id,radius:tuning(s).sigilRadius,expires:Infinity,next:s.now});
  },
  bloodBond(s,p,c){
    const t=sigil(s,c.target);
    validate(near(s,p,t),'Find a nearby sigil.');
    const allies=s.players.filter(v=>v!==p&&survivor(v)&&standing(v)&&near(s,t,v,tuning(s).sigilRadius));
    validate(allies.length,'No ally is in the sigil’s radius.');
    validate(!s.kitWorld.fields.some(f=>f.sigil===t.id),'This sigil is already bonded.');
    const link=field(s,p,'blood',t,{sigil:t.id,expires:Infinity});
    for(const ally of allies)ally.kit.links.push(link.id);
  },
  unholyGround(s,p,c){
    const t=sigil(s,c.target);
    validate(near(s,p,t),'Find a nearby sigil.');
    validate(!s.kitWorld.fields.some(f=>f.sigil===t.id),'This sigil is already bonded.');
    const victims=s.players.filter(v=>survivor(v)&&standing(v)&&near(s,t,v,tuning(s).sigilRadius-.25));
    validate(victims.length,'No Degen is in the sigil’s radius.');
    const link=field(s,p,'unholy',t,{sigil:t.id,radius:tuning(s).sigilRadius,expires:Infinity,targets:victims.map(v=>v.id)});
    for(const v of victims){
      setEffect(s,v,'EXHAUSTED',Infinity,p,link.id);
      setEffect(s,v,'BOUND',Infinity,p,link.id);
    }
  },
  myHouse(s,p,c){
    const t=roomChoice(s,p,c.target);
    validate(!s.contracted&&!s.kitWorld.locks[t.id]&&!Object.values(s.kitWorld.barricades).some(x=>x.room===t.id),'This room has an active lock.');
    s.kitWorld.permits[t.id]=s.now+tuning(s).cooldown;
  },
  ceo(s,p,c,h){
    const hatch=HATCHES.find(x=>x.id===c.target&&!x.egress);
    validate(!s.contracted&&!s.kitWorld.locks.tunnels&&s.tunnel.state!=='locked'&&near(s,p,hatch&&point(hatch.x,hatch.z,p.floor))&&p.floor==='L0','The tunnel entrance is unavailable.');
    if(s.tunnel.state!=='open')s.tunnel={state:'open',until:s.now+s.rules.tunnelOpenTime};
    Object.assign(p,point(hatch.x,hatch.z,'B1'));doorNotice(s,p,'Degen entered the tunnels',h);
  },
  lockIn(s,p,c){
    const key=c.target==='tunnels'?'tunnels':roomChoice(s,p,c.target).id;
    validate(!s.kitWorld.locks[key],'An ability lock already controls this target.');
    s.kitWorld.locks[key]={id:uid(),kind:'queenpin',owner:p.id};
  },
  problemChild(s,p){
    const t=at(p);
    validate(!blocked(s,p,t.x,t.z),'Find a clear space for a trap.');
    field(s,p,'rabbitTrap',t,{radius:tuning(s).trapRadius});
  },
  bunnyTrap(s,p,c){
    const {box}=crate(s,p,c.target);
    validate(!box.searched&&!box.burn&&!box.kitTrap&&!s.traps.some(trap=>trap.container===c.target),'Use an unopened, uncompromised crate.');
    box.kitTrap={id:uid(),owner:p.id,kind:'bunny'};
  },
  hareTrigger(s,p,c,h){return crouch(s,p,c,h,'hare');},
  bunnyHop(s,p,c,h){return crouch(s,p,c,h,'hop');},
  lightNight(s,p,c){applyLight(s,p,aimed(s,p,c),'glow');},
  afterglow(s,p){applyLight(s,p,p,'afterglow');},
  blacklight(s,p,c){launch(s,p,'uvThrow',aimed(s,p,c));},
  gotYou(s,p,c){
    if(p.kit.carry){uncarry(s,p);return false;}
    const v=actor(s,c.target);
    validate(v?.health==='DOWN'&&survivor(v)&&!v.kit?.carriedBy&&near(s,p,v,s.rules.equipmentReach),'No eligible DØWNED ally in reach.');
    p.kit.carry=v.id;v.kit.carriedBy=p.id;
    return false;
  },
  fiveFingers(s,p,c,h,skill,commit){
    const {box,target}=crate(s,p,c.target);
    validate(box.searched&&box.original&&!box.upgraded&&!box.burn,'No upgrade is available from this crate.');
    if(!commit)return intoChannel(s,p,skill,c,h);
    box.upgraded=true;
    s.items.push({id:uid(),type:box.original,uses:1+A.upgradeUses,upgraded:true,survivorOnly:true,...at(target)});
  },
  shutUp(s,p,c,h,skill,commit){
    const v=actor(s,c.target);
    validate(v?.health==='DOWN'&&near(s,p,v,s.rules.equipmentReach),'No DØWNED Degen in reach.');
    if(!commit)return intoChannel(s,p,skill,c,h);
    v.kit.muffledUntil=s.now+tuning(s).muffledLife;
  },
  onTime(s,p){field(s,p,'timer',p,{expires:s.now+A.timerDelay});},
  borrowedTime(s,p,c){
    const {record}=gen(s,p,c.target);
    validate(record.progress<s.rules.repair&&!record.borrowed,'Use an incomplete, unmodified generator.');
    record.borrowed=true;
    for(const player of s.players){
      if(player.skillCheck?.generator===c.target&&player.skillCheck.expires>s.now)player.skillCheck.expires+=A.extraCheckTime;
    }
  },
  tickTock(s,p,c){
    const t=localDoor(s,p,c.target);
    validate(!s.kitWorld.fields.some(f=>f.kind==='doorTimer'&&f.room===t.room),'This room already has an armed timer.');
    field(s,p,'doorTimer',t,{room:t.room});
  },
  motionSensor(s,p,c){field(s,p,'sensor',c.position?aimed(s,p,c,tuning(s).sensorThrow):p);},
  locationServices(s,p,c,h,skill,commit){
    const target=aimed(s,p,c);
    if(!commit)return intoChannel(s,p,skill,{...c,position:at(target)},h);
    launch(s,p,'tracking',target);
  },
  panopticon(s,p,c){field(s,p,'camera',c.position?aimed(s,p,c,tuning(s).sensorThrow):p);},
  doubleDose(s,p,c,h,skill,commit){
    const target=actor(s,c.target);
    validate(same(p,target)&&survivor(target)&&standing(target)&&target.hp===1&&target!==p&&near(s,p,target,tuning(s).throwDistance),'Select an injured ally in sight.');
    validate(p.kit.compound,'A CØMPØUND Ø vial is required.');
    if(!commit)return intoChannel(s,p,skill,c,h);
    launch(s,p,'heal',target);
    p.kit.compound=false;
  },
  inhibitor(s,p,c,h,skill,commit){
    const target=aimed(s,p,c);
    validate(p.kit.compound,'A CØMPØUND Ø vial is required.');
    if(!commit)return intoChannel(s,p,skill,{...c,position:at(target)},h);
    launch(s,p,'inhibitor',target);
    if(tuning(s).consumeInhibitor)p.kit.compound=false;
  },
  molotoxic(s,p,c,h,skill,commit){
    const target=aimed(s,p,c);
    if(!commit)return intoChannel(s,p,skill,{...c,position:at(target)},h);
    launch(s,p,'toxin',target);
  },
  vandalize(s,p,c,h,skill,commit){
    const t=localDoor(s,p,c.target),w=s.kitWorld;
    validate(!w.barricades[t.id]&&!p.kit.used.vandalize,'VANDALIZE has already been used this match.');
    if(!commit)return intoChannel(s,p,skill,c,h);
    p.kit.used.vandalize=true;
    w.barricades[t.id]={...t,kind:'barricade',owner:p.id};
  },
  playDead(s,p,c,h){
    if(!p.kit.fake){p.kit.fake=true;return false;}
    p.kit.fake=false;
    const killer=s.players.find(v=>!survivor(v));
    if(standing(killer)&&visibleTo(s,p,killer))field(s,p,'fakeTrap',p,{radius:tuning(s).trapRadius,expires:s.now+tuning(s).brief});
    else p.kit.slowUntil=s.now+tuning(s).brief;
  },
  publicDisturbance(s,p,c,h){
    const radius=tuning(s).adversityRadius;
    for(const v of s.players)if(v!==p&&same(p,v)&&standing(v)&&survivor(v)&&distance(p,v)<=radius){
      const inner=distance(p,v)<=radius/3;
      h.effect(s,v,inner?'SHOOK':'EXHAUSTED',inner?tuning(s).stunt:tuning(s).exhaust,p,'disturbance:'+p.id);
    }
    h.event(s,'kitNoise',p);
  },
  phantom(s,p){p.kit.phantomUntil=s.now+tuning(s).brief;},
  echo(s,p){field(s,p,'decoy',p,{expires:s.now+A.decoyLife,next:s.now});},
  quadrantBlackout(s,p,c,h,skill,commit){
    const {target,record}=gen(s,p,c.target);
    validate(!s.contracted&&record.progress>=s.rules.repair,'A completed generator before LØCKDØWN is required.');
    if(!commit)return intoChannel(s,p,skill,c,h);
    record.progress=0;record.sabotaged=true;record.borrowed=false;
    if(s.players.some(v=>survivor(v)&&standing(v)&&same(v,target)&&quadrantAt(v.x,v.z)===c.target))s.kitWorld.cut[c.target]=true;
    generatorSabotaged(s,p,c.target,h);
    h.event(s,'sabotage',target);
  },
  crateIgnite(s,p,c,h,skill,commit){
    const {target,box}=crate(s,p,c.target);
    validate(!box.burn&&!box.ignitedOnce,'This crate has already been ignited.');
    if(!commit)return intoChannel(s,p,skill,c,h,s.rules.signatureWindup);
    box.item=null;box.burn=s.now;box.ignitedOnce=true;box.kitTrap=null;box.antidote=false;box.compound=null;
    s.items=s.items.filter(item=>item.crate!==target.id);
    const flames=fire(s,p,target);flames.crate=target.id;
    h.event(s,'fire',target);
  },
  burnItDown(s,p,c,h){fire(s,p,p);h.event(s,'fire',p);},
  firework(s,p,c){launch(s,p,'firework',aimed(s,p,c));},
  crateFireTrap(s,p,c){
    const {box}=crate(s,p,c.target);
    validate(!box.searched&&!box.burn&&!box.kitTrap&&!box.ignitedOnce&&!s.traps.some(trap=>trap.container===c.target),'Use an unopened, uncompromised crate.');
    box.kitTrap={id:uid(),owner:p.id,kind:'fire'};
  },
  burningBridges(s,p,c,h){
    const t=localDoor(s,p,c.target);
    fire(s,p,t);h.event(s,'fire',t);
  },
  crossedWires(s,p,c){
    const {record}=gen(s,p,c.target);
    validate(!record.crossedWires,'This generator is already wired.');
    record.crossedWires=p.id;
  },
  hotBox(s,p,c){
    const room=here(p);
    validate(room,'Enter a room to deploy smoke.');
    field(s,p,'smoke',p,{room,expires:s.now+tuning(s).toxinFieldLife});
  },
  noiseComplaint(s,p,c){
    const room=here(p);
    validate(room,'Enter a room to arm it.');
    validate(!s.kitWorld.fields.some(f=>f.kind==='noise'&&f.room===room),'This room is already armed.');
    field(s,p,'noise',p,{room,expires:s.now+A.complaintLife});
  },
};

const deploys=new Set(['distortion','bloodBond','unholyGround','problemChild','lightNight','afterglow','blacklight','onTime','tickTock','motionSensor','panopticon','inhibitor','molotoxic','echo','crateIgnite','burnItDown','burningBridges','hotBox','noiseComplaint']);
export function useKit(s,p,command,h,commit=false){
  validate(v6(s)&&p.kit,'This room is using an older ruleset.');
  const skill=kitFor(p.character,p.role).find(x=>x.id===command.id);
  const handler=skill&&abilities[skill.id];
  validate(handler,'That ability is unavailable for your assigned role.');
  validate(standing(p)&&!p.kit.carriedBy&&!p.status.STUNNED&&!p.status.CRIPPLED&&!p.status.SHOOK,'Your current state prevents this ability.');
  validate(!p.kit.fake||skill.id==='playDead','Get up before using that ability.');
  validate(!p.kit.crouch||['bunnyHop','hareTrigger'].includes(skill.id),'Release your crouch first.');
  validate((p.kit.cooldowns[cooldown(skill)]??0)<=s.now,'This ability is cooling down.');
  validate(!p.attack,'Wait for the attack to finish.');
  if(!commit)validate(!p.action,'Finish or cancel the current interaction first.');
  if(deploys.has(skill.id))capacity(s,p);
  if(handler(s,p,command,h,skill,commit)!==false)used(s,p,skill);
}

function crouch(s,p,c,h,kind){
  if(!p.kit.crouch){
    p.kit.crouch={kind,start:s.now,stacks:0};return false;
  }
  const {stacks}=p.kit.crouch;
  validate(stacks>0,'Hold the crouch for at least five seconds.');
  if(kind==='hare'){
    p.kit.crouch=null;p.kit.hareUntil=s.now+stacks;return;
  }
  const target=aimed(s,p,c,tuning(s).hopDistance*stacks);
  const d=distance(p,target),steps=Math.ceil(d/.20);
  let previous=at(p);
  for(let i=1;i<=steps;i++){
    const pos=point(p.x+(target.x-p.x)*i/steps,p.z+(target.z-p.z)*i/steps,p.floor);
    if(blocked(s,previous,pos.x,pos.z))break;
    previous=pos;
  }
  p.kit.leap={from:at(p),to:previous,until:s.now+tuning(s).hopTime,start:s.now};
  return false;
}
export function kitPace(s,p){
  if(!p.kit)return 1;
  if(p.kit.carriedBy||p.kit.fake||p.kit.crouch||p.kit.leap||statuses(p,'SHOOK')||statuses(p,'BUNNYBOUND'))return 0;
  let value=p.character==='hellbunny'&&survivor(p)?tuning(s).rabbitSpeed:1;
  if(p.kit.hareUntil>s.now)value*=tuning(s).hareSpeed;
  if(p.kit.phantomUntil>s.now)value*=tuning(s).phantomSpeed;
  if(p.kit.slowUntil>s.now)value*=tuning(s).recklessCrashSpeed;
  if(p.kit.carry)value*=tuning(s).carrySpeed;
  if(s.kitWorld.fields.some(f=>f.kind==='afterglow'&&standing(actor(s,f.owner))&&survivor(p)&&near(s,f,p,f.radius)))value*=tuning(s).afterglowSpeed;
  return value;
}
export function kitStep(s,p,x,z){
  return !s.kitWorld?.fields.some(f=>f.kind==='unholy'&&f.targets.includes(p.id)&&
    distance(f,{x,z})>Math.max(f.radius,distance(f,p)));
}
export function kitWork(s,p,kind){
  if(!p.kit)return 1;
  let scale=1;
  if(p.character==='wildcard'&&(survivor(p)?['repair','field','override','afterOverride','hatch','loot','disarm','kitCounter'].includes(kind):
    ['sabotage','override','disarm','kitCounter'].includes(kind)))scale*=tuning(s).specialistSpeed;
  if(p.character==='delinquent'&&survivor(p)&&p.hp===1)scale*=tuning(s).injuryWorkSpeed;
  if(kind==='repair')scale*=1+(p.kit.repairStacks??0)*tuning(s).borrowedRepairBonus;
  return scale;
}
export function uncarry(s,p){
  if(!p.kit)return;
  const carried=actor(s,p.kit.carry);
  const carrier=actor(s,p.kit.carriedBy);
  if(carried?.kit)carried.kit.carriedBy=null;
  if(carrier?.kit)carrier.kit.carry=null;
  p.kit.carry=p.kit.carriedBy=null;
}
export function protectHit(s,p){
  for(const id of p.kit?.links??[]){
    const f=s.kitWorld.fields.find(f=>f.id===id);
    const t=f&&sigil(s,f.sigil);
    if(t){breakSigil(s,t);return true;}
  }
  return false;
}
export function kitAttackHit(s,p,v,h){
  if(!p.kit)return;
  if(p.character==='wildcard'){
    const item=v.inventory[v.selected];
    if(item){s.items.push({...item,...at(v)});v.inventory[v.selected]=null;}
  }
  if(p.character==='raven'&&standing(v))h.effect(s,v,'NEON',tuning(s).exhaust,p,'neon:'+p.id);
  if(p.character==='toxicologist')applyOverdose(s,v,p);
}
export function generatorSabotaged(s,p,id,h){
  const record=s.generators[id];
  if(!v6(s))return;
  record.borrowed=false;
  if(record.crossedWires){
    h.effect(s,p,'STUNNED',tuning(s).stunt,actor(s,record.crossedWires),'wires:'+id);
    delete record.crossedWires;
  }
  recordInteraction(s,p,GENERATORS[id],'Generator');
}
export function doorNotice(s,p,text,h){
  if(!v6(s)||!survivor(p))return;
  for(const v of s.players)if(v.character==='queenpin'&&!survivor(v)&&standing(v))h.message(s,v,text);
}
export function recordInteraction(s,p,target,label){
  if(!v6(s)||!target||!survivor(p))return;
  const key=target.id??target.x+':'+target.z+':'+target.floor;
  s.kitWorld.interacted[key]={...at(target),label,until:s.now+tuning(s).paperLife};
}
export function openedKitCrate(s,p,t,box,h){
  if(!p.kit)return;
  recordInteraction(s,p,t,'Opened crate');
  const trap=box.kitTrap,owner=trap&&actor(s,trap.owner);
  if(owner&&owner!==p&&survivor(p)){
    box.kitTrap=null;
    if(trap.kind==='fire'){
      box.burn=s.now;box.ignitedOnce=true;box.item=null;
      const flames=fire(s,owner,t);flames.crate=t.id;h.event(s,'fire',t);
      h.damage(s,p,'Trapped crate');
    }else{
      p.kit.bunny={id:trap.id,crate:t.id};setEffect(s,p,'BUNNYBOUND',Infinity,owner,trap.id);
    }
  }
  if(!standing(p)||!survivor(p))return;
  if(p.character==='raven'){
    p.kit.charges??={color:glowColor(s),count:0};
    p.kit.charges.count=Math.min(tuning(s).glowSupplyCap,p.kit.charges.count+1);
  }
  if(box.compound===p.id){p.kit.compound=true;box.compound=null;}
  if(box.antidote&&!box.burn){
    s.items.push({id:uid(),type:'antidote',survivorOnly:true,...at(t)});box.antidote=false;
  }
}
export function consumeKitItem(s,p,item){
  if(item.type!=='antidote')return false;
  validate(survivor(p)&&p.status.OVERDOSE,'ANTIDØTE Ø can only cure an active ØVERDØSE.');
  cure(p);return true;
}
export function kitYell(s,p,h){
  validate(v6(s)&&p.health==='DOWN'&&!p.kit.fake,'YELL is only available while DØWNED.');
  validate(!(p.kit.muffledUntil>s.now),'Your YELL is muffled.');
  validate((p.kit.yellAt??0)<=s.now,'Wait before yelling again.');
  p.kit.yellAt=s.now+tuning(s).brief;
  h.event(s,'kitNoise',p);
}
function physicalTarget(s,p,id){
  const t=sigil(s,id)??s.kitWorld.fields.find(f=>f.id===id)??s.kitWorld.barricades[id];
  if(t?.kind==='sigil')return t;
  if(t?.kind==='fire'&&!survivor(p))return t;
  if(t?.kind==='barricade'||t?.kind==='decoy'||t?.kind==='glow'||t?.kind==='afterglow')return t;
  if(t?.kind==='camera'&&survivor(p))return t;
  return null;
}
export function kitCounter(s,p,c,h,commit=false){
  validate(v6(s)&&standing(p)&&p.kit&&!p.kit.fake&&!p.kit.carriedBy&&!p.kit.crouch,'Counterplay is unavailable in your current state.');
  const w=s.kitWorld;
  if(c.mode==='untie'){
    validate(p.kit.bunny,'No trap to remove.');
    if(!commit)return h.start(s,p,'kitCounter','untie',tuning(s).manualOverride,{cast:c});
    removeEffect(p,'BUNNYBOUND',p.kit.bunny.id);p.kit.bunny=null;return;
  }
  if(c.mode==='unlock'){
    const t=c.target==='tunnels'?site('tunnel-switch',p.floor):findDoor(c.target);
    const hatch=c.target==='tunnels'&&HATCHES.find(x=>near(s,p,point(x.x,x.z,p.floor)));
    const key=c.target==='tunnels'?'tunnels':t?.room;
    validate(survivor(p)&&(c.target==='tunnels'?near(s,p,t,tuning(s).doorReach)||hatch:atEntrance(s,p,t))&&(w.locks[key]||s.contracted&&key!=='after'&&key!=='tunnels'&&['control','kitchen','office'].includes(key)&&!w.released[key]&&here(p)!==key),'Find a locked door or tunnel control.');
    if(!commit)return h.start(s,p,'kitCounter',c.target,tuning(s).manualOverride,{cast:c});
    if(w.locks[key])delete w.locks[key];else w.released[key]=true;
    doorNotice(s,p,'Degen overrode a locked door',h);return;
  }
  const t=physicalTarget(s,p,c.target);
  validate(t?.kind==='barricade'?atEntrance(s,p,t):near(s,p,t,tuning(s).doorReach),'No eligible object in reach.');
  if(!commit)return h.start(s,p,'kitCounter',c.target,tuning(s).channel,{cast:c});
  if(t.kind==='sigil'){breakSigil(s,t);h.event(s,'kitBreak',t);}
  else if(t.kind==='barricade'){delete w.barricades[t.id];h.event(s,'kitBreak',t);}
  else{
    if(['glow','afterglow'].includes(t.kind))floorLight(s,p,t,'glowPool',tuning(s).glowPoolLife,t.radius,t.color);
    if(t.crate)s.loot[t.crate].burn=null;
    removeField(s,t.id);h.event(s,'kitBreak',t);
  }
}

function crouchTick(s,p,h){
  const c=p.kit.crouch,leap=p.kit.leap;
  if(!standing(p)||p.status.STUNNED||p.status.SHOOK){
    p.kit.crouch=p.kit.leap=null;
    return;
  }
  if(c)c.stacks=Math.min(A.crouchCap,Math.floor((s.now-c.start)/A.crouchInterval));
  if(!leap)return;
  const {from,to}=leap;
  const progress=Math.min(1,(s.now-leap.start)/(leap.until-leap.start));
  const x=from.x+(to.x-from.x)*progress,z=from.z+(to.z-from.z)*progress;
  const valid=p.floor===from.floor&&!blocked(s,p,x,z);
  if(valid){p.x=x;p.z=z;}
  if(progress<1&&valid)return;
  p.kit.leap=null;
  const hit=valid&&s.players.find(v=>survivor(v)&&standing(v)&&near(s,p,v,tuning(s).hitRadius));
  if(hit)h.damage(s,hit,'BUNNY HOP');
  else{
    p.kit.crouch=null;
    const skill=kitFor(p.character,p.role).find(x=>x.id==='bunnyHop');
    used(s,p,skill);
  }
  h.event(s,hit?'strike':'miss',p);
}

function projectileImpact(s,p,projectile,target,h){
  const d=tuning(s),t=at(projectile);
  switch(projectile.kind){
    case 'tracking':
      if(target)setEffect(s,target,'TRACKED',A.trackDart,p,projectile.id);
      break;
    case 'basic':
      if(target&&h.damage(s,target,'Basic attack'))kitAttackHit(s,p,target,h);
      h.event(s,target?'strike':'miss',t,{sound:'projectile'});
      break;
    case 'heal':
      if(target&&survivor(target)&&target.hp===1)h.heal(s,target);
      break;
    case 'glowThrow':floorLight(s,p,t,'glow',d.neonLife,d.fieldRadius,projectile.color);break;
    case 'uvThrow':floorLight(s,p,t,'uv',d.neonLife,d.fieldRadius,0x9877f5);break;
    case 'inhibitor':field(s,p,'inhibitor',t,{expires:s.now+d.toxinFieldLife});break;
    case 'toxin':field(s,p,'toxin',t,{expires:s.now+A.toxinLife});break;
    case 'firework':
      for(const v of s.players)if(standing(v)&&near(s,t,v,d.fieldRadius))h.effect(s,v,'STUNNED',A.fireworkStun,p,projectile.id);
      h.event(s,'kitNoise',t);break;
  }
}
export function basicProjectile(s,p,attack){
  s.kitWorld.projectiles.push({id:uid(),owner:p.id,kind:'basic',...at(attack),
    dx:Math.sin(attack.yaw),dz:Math.cos(attack.yaw),remaining:attack.range,width:attack.width});
}
function advanceProjectiles(s,h){
  const d=tuning(s);
  s.kitWorld.projectiles=s.kitWorld.projectiles.filter(q=>{
    const owner=actor(s,q.owner);
    if(!standing(owner))return false;
    let range=Math.min(q.remaining,d.projectileSpeed*s.dt);
    let impact=false,hit=null;
    while(range>1e-8&&!impact){
      const step=Math.min(.18,range),next=point(q.x+q.dx*step,q.z+q.dz*step,q.floor);
      if(!lineClear(s,q,next)){impact=true;break;}
      q.x=next.x;q.z=next.z;q.remaining-=step;range-=step;
      if(['heal','tracking','basic'].includes(q.kind)){
        const radius=q.kind==='basic'?q.width:d.hitRadius;
        const candidates=s.players.filter(v=>v!==owner&&standing(v)&&near(s,q,v,radius)&&
          (q.kind==='tracking'||survivor(v)&&(q.kind!=='heal'||v.hp===1)));
        hit=candidates.sort((a,b)=>distance(q,a)-distance(q,b))[0];
        impact=Boolean(hit);
      }
    }
    if(!impact&&q.remaining>1e-6)return true;
    projectileImpact(s,owner,q,hit,h);return false;
  });
}

function updateField(s,f,h){
  const p=actor(s,f.owner),d=tuning(s);
  if(f.sigil&&(!sigil(s,f.sigil)||!standing(p)||f.kind==='aura'&&!near(s,f,p,f.radius)))return removeField(s,f.id);
  if(s.now>=f.expires){
    if(f.kind==='timer')for(const v of s.players)if(standing(v)&&near(s,f,v,f.radius))h.effect(s,v,'BLINDED',A.timerBlind,p,f.id);
    return removeField(s,f.id);
  }
  if(f.kind==='decoy'&&s.now>=f.next){h.event(s,'prey',f,{variant:1});f.next=s.now+d.brief;}
  if(f.kind==='aura'&&s.now>=f.next){f.next=s.now+d.apparitionEvery;f.apparitionUntil=s.now+d.apparitionLife;}
  for(const v of s.players){
    if(!standing(v))continue;
    const inRoom=['smoke','noise','doorTimer'].includes(f.kind);
    const inside=inRoom?same(v,f)&&here(v)===f.room:near(s,f,v,f.radius);
    const entered=inside&&!Object.hasOwn(f.seen,v.id);
    if(entered)f.seen[v.id]=s.now;
    if(entered&&f.kind==='doorTimer'&&survivor(v)&&!f.activated&&!s.kitWorld.locks[f.room]){
      f.activated=true;
      s.kitWorld.locks[f.room]={id:f.id,owner:f.owner,kind:'timer',due:s.now+A.trapCountdown};
    }
    if(!inside){
      if(Object.hasOwn(f.seen,v.id))delete f.seen[v.id];
      if(['uv','camera','smoke','noise','toxin','inhibitor'].includes(f.kind)){
        for(const key of ['TRACKED','SHROUDED','EXHAUSTED'])removeEffect(v,key,f.id);
      }
      continue;
    }
    if(entered&&f.kind==='sensor'&&p){
      h.event(s,'kitSensor',f);marker(s,p,'sensor',{label:'Motion sensor triggered',...at(f)});
    }
    if(['rabbitTrap','fakeTrap'].includes(f.kind)&&!survivor(v)&&v!==p){
      h.effect(s,v,f.kind==='rabbitTrap'?'BUNNYBOUND':'STUNNED',d.stunt,p,source('sprung',f.id));
      removeField(s,f.id);return;
    }
    if(f.kind==='smoke'&&survivor(v))h.effect(s,v,'SHROUDED',d.fieldRefresh,p,f.id);
    if(f.kind==='uv'&&survivor(v)||f.kind==='camera'&&survivor(v)&&Math.hypot(v.vx,v.vz)>.1)h.effect(s,v,'TRACKED',d.fieldRefresh,p,f.id);
    if(f.kind==='uv'&&survivor(v))h.effect(s,v,'NEON',d.exhaust,p,source('uvNeon',f.id));
    if(f.kind==='inhibitor'||f.kind==='toxin')h.effect(s,v,'EXHAUSTED',d.fieldRefresh,p,f.id);
    if(f.kind==='toxin'&&s.now-f.seen[v.id]>A.toxinExposure)applyOverdose(s,v,p);
    if(f.kind==='noise'&&survivor(v)){
      if(entered){h.effect(s,v,'STUNNED',d.stunt,p,source('bang',f.id));h.event(s,'kitNoise',f);}
      if(s.now-f.seen[v.id]>=d.stunt)h.effect(s,v,'EXHAUSTED',d.fieldRefresh,p,f.id);
    }
  }
}
export function advanceKits(s,h){
  if(!v6(s))return;
  const d=tuning(s);
  advanceProjectiles(s,h);
  for(const p of s.players){
    if(!p.kit)continue;
    crouchTick(s,p,h);
    if(p.kit.carry){
      const ally=actor(s,p.kit.carry);
      if(ally?.health!=='DOWN'||!standing(p)||p.status.STUNNED||!same(p,ally)||
        (!ally.bot&&s.now-ally.seenAt>s.rules.reconnect))uncarry(s,p);
      else Object.assign(ally,at(p),{facing:p.facing,vx:p.vx,vz:p.vz});
    }
    if(p.health!=='DOWN')p.kit.muffledUntil=0;
    if(!standing(p)){p.kit.fake=false;continue;}
    const killer=s.players.find(v=>!survivor(v));
    if(p.character==='remnant'&&survivor(p)&&standing(killer)&&visibleTo(s,p,killer)){
      marker(s,p,'lastSeen',{label:'Killer last seen',...at(killer),lifetime:d.remnantMemory});
    }
    if(p.character==='disruptor'&&survivor(p)&&p.action?.kind==='repair'&&standing(killer)&&same(p,killer)&&distance(p,killer)<=d.checkRange&&
       s.now>(p.kit.glitchAt??0)){
      p.kit.glitchAt=s.now+d.glitchInterval;
      marker(s,killer,'glitch',{label:'STATIC BØX',lifetime:d.glitchLife});
    }
    if(survivor(p)&&p.status.NEON&&Math.hypot(p.vx,p.vz)>.15&&s.now>(p.kit.neonAt??0)){
      p.kit.neonAt=s.now+d.neonFootstepInterval;
      const raven=actor(s,p.status.NEON.owner);
      if(raven)marker(s,raven,'neon:'+p.id,{label:'NEØN trail',...at(p),lifetime:d.brief});
    }
  }
  for(const f of [...s.kitWorld.fields])if(s.kitWorld.fields.includes(f))updateField(s,f,h);
  for(const [room,lock] of Object.entries(s.kitWorld.locks)){
    if(lock.kind==='timer'&&lock.due!==null&&s.now>=lock.due){
      lock.due=null;
      for(const p of s.players)if(survivor(p)&&standing(p)&&here(p)===room)h.damage(s,p,'TICK TØCK');
    }
  }
  for(const [key,entry] of Object.entries(s.kitWorld.interacted))if(entry.until<=s.now)delete s.kitWorld.interacted[key];
}
const fieldBySkill={distortion:'aura',bloodBond:'blood',unholyGround:'unholy',problemChild:'rabbitTrap',
  lightNight:'glow',afterglow:'afterglow',blacklight:'uv',onTime:'timer',tickTock:'doorTimer',
  motionSensor:'sensor',panopticon:'camera',inhibitor:'inhibitor',molotoxic:'toxin',echo:'decoy',
  burnItDown:'fire',burningBridges:'fire',hotBox:'smoke',noiseComplaint:'noise'};
function activeSkill(s,p,id){
  if(p.action?.kind==='kit'&&p.action.id===id)return true;
  if(id==='attack')return Boolean(p.attack);
  if(id==='gotYou')return Boolean(p.kit.carry);
  if(id==='playDead')return Boolean(p.kit.fake);
  if(id==='phantom')return p.kit.phantomUntil>s.now;
  if(id==='hareTrigger')return p.kit.crouch?.kind==='hare'||p.kit.hareUntil>s.now;
  if(id==='bunnyHop')return p.kit.crouch?.kind==='hop'||Boolean(p.kit.leap);
  if(id==='opportunist')return p.kit.repairStacks>0;
  if(id==='deadSilent')return inDarkness(s,p);
  const field=fieldBySkill[id];
  return Boolean(field&&s.kitWorld.fields.some(f=>f.owner===p.id&&f.kind===field&&f.expires>s.now));
}

function acceptsTarget(s,p,skill,t){
  if(skill.target!==t.type&&!(skill.target==='room-or-tunnel'&&['room','tunnel'].includes(t.type)))return false;
  const {id}=skill, w=s.kitWorld, box=s.loot[t.id], gen=s.generators[t.id];
  switch(id){
    case 'distortion':case 'bloodBond':case 'unholyGround':{
      const site=sigil(s,t.id);
      if(!near(s,p,site)||w.fields.some(f=>f.sigil===t.id))return false;
      return id==='distortion'||s.players.some(v=>(id!=='bloodBond'||v!==p)&&survivor(v)&&standing(v)&&
        near(s,site,v,tuning(s).sigilRadius-(id==='unholyGround'?.25:0)));
    }
    case 'lockIn':return !w.locks[t.id];
    case 'myHouse':return !s.contracted&&!w.locks[t.id]&&!Object.values(w.barricades).some(x=>x.room===t.id);
    case 'ceo':return p.floor==='L0'&&!s.contracted&&!w.locks.tunnels&&s.tunnel.state!=='locked'&&HATCHES.some(h=>h.id===t.id&&!h.egress);
    case 'gotYou':case 'shutUp':{const v=actor(s,t.id);return v?.health==='DOWN'&&near(s,p,v,s.rules.equipmentReach)&&(id==='shutUp'||!v.kit?.carriedBy);}
    case 'doubleDose':{const v=actor(s,t.id);return v?.hp===1&&near(s,p,v,tuning(s).throwDistance);}
    case 'bunnyTrap':case 'crateFireTrap':
      return box&&!box.searched&&!box.burn&&!box.kitTrap&&(id==='bunnyTrap'||!box.ignitedOnce)&&!s.traps.some(x=>x.container===t.id);
    case 'crateIgnite':return box&&!box.burn&&!box.ignitedOnce;
    case 'fiveFingers':return box?.searched&&box.original&&!box.upgraded&&!box.burn;
    case 'borrowedTime':return gen&&gen.progress<s.rules.repair&&!gen.borrowed;
    case 'crossedWires':return gen&&!gen.crossedWires;
    case 'quadrantBlackout':return !s.contracted&&gen?.progress>=s.rules.repair;
    case 'vandalize':return !w.barricades[t.id]&&!p.kit.used.vandalize;
    default:return true;
  }
}

export function activeKitView(s,p){
  if(!v6(s)||!p.kit)return null;
  const w=s.kitWorld;
  const matching=typeof p.character==='string'&&rosterById.has(p.character);
  const available=[];
  const add=(type,target,label=target.label??target.id)=>available.push({
    type,id:target.id,label,...(Number.isFinite(target.x)&&{x:target.x,z:target.z}),
  });
  if(p.character==='queenpin'&&p.floor==='L0'){
    for(const room of ROOMS)add('room',{...room,x:(room.rect.x1+room.rect.x2)/2,z:(room.rect.z1+room.rect.z2)/2},room.name);
    if(!survivor(p))add('tunnel',{id:'tunnels'},'The Underbelly');
  }else{
    const room=ROOMS.find(r=>r.id===here(p));
    if(room)add('room',room,room.name);
  }
  for(const f of w.fields){
    if(!same(p,f))continue;
    const known=visibleTo(s,p,f);
    if((known||f.owner===p.id)&&near(s,p,f,tuning(s).doorReach)&&physicalTarget(s,p,f.id))add('remove',f,'Destroy '+f.kind);
  }
  for(const t of w.sigils)if(!t.destroyed){
    if((visibleTo(s,p,t)||p.character==='occultist')&&near(s,p,t,tuning(s).doorReach))add('sigil',t,'Sigil · '+t.room);
  }
  for(const d of doors){
    if(atEntrance(s,p,d)){
      if(near(s,p,d,tuning(s).doorReach))add('door',d);
      if(w.barricades[d.id])add('remove',d,'Destroy barricade');
      if(survivor(p)&&(w.locks[d.room]||s.contracted&&here(p)!==d.room&&['control','kitchen','office'].includes(d.room)&&!w.released[d.room]))add('unlock',d,'Override '+d.label);
    }
  }
  if(survivor(p)&&w.locks.tunnels&&(near(s,p,site('tunnel-switch',p.floor),tuning(s).doorReach)||
    HATCHES.some(x=>near(s,p,point(x.x,x.z,p.floor)))))add('unlock',{id:'tunnels'},'Override tunnels');
  for(const t of STATIC_TARGETS)if(t.floor===p.floor&&['loot','repair','hatch'].includes(t.kind)&&near(s,p,t,t.kind==='repair'?2:undefined)){
    add({loot:'crate',repair:'generator',hatch:'hatch'}[t.kind],t);
  }
  for(const v of s.players)if(p!==v&&survivor(v)&&v.floor===p.floor&&visibleTo(s,p,v)&&
    (v.health==='DOWN'||v.hp===1)&&distance(p,v)<=tuning(s).throwDistance){
    add('ally',v,rosterById.get(v.character)?.name??'Degen');
  }
  const projected=kitFor(p.character,p.role).map((skill,index)=>{
    const {id}=skill;
    const targeting=skill.target!=='passive'&&skill.target!=='self'&&!['ground','direction'].includes(skill.target);
    const targets=targeting?available.filter(t=>acceptsTarget(s,p,skill,t)):null;
    const active=activeSkill(s,p,id);
    const charges=['lightNight','afterglow'].includes(id)?p.kit.charges?.count??0:
      ['inhibitor','doubleDose'].includes(id)?Number(Boolean(p.kit.compound)):
      id==='vandalize'?Number(!p.kit.used.vandalize):null;
    const hold=['hareTrigger','bunnyHop'].includes(id)&&Boolean(p.kit.crouch);
    const reason=['hotBox','noiseComplaint'].includes(id)&&!here(p)?'Enter a room':null;
    const range=['motionSensor','panopticon'].includes(id)?tuning(s).sensorThrow:
      id==='bunnyHop'?p.kit.crouch?tuning(s).hopDistance*p.kit.crouch.stacks:null:
      tuning(s).throwDistance;
    return { id,label:skill.label,target:skill.target,text:skill.text,icon:skill.icon,slot:index,
      cooldownSeconds:id==='attack'?null:perkValue(s,p,'cooldown',skill.cooldown??tuning(s).cooldown,{ability:id}),
      until:id==='attack'?p.cooldowns.attack??0:p.kit.cooldowns[cooldown(skill)]??0,
      targets,active,charges,range,hold,reason,
      ...(id==='gotYou'&&p.kit.carry&&{targets:null}),
    };
  });
  const contacts=available.filter(x=>['remove','unlock','sigil'].includes(x.type))
    .map(x=>({act:'kitCounter',mode:x.type==='unlock'?'unlock':'remove',target:x.id,label:x.type==='sigil'?'Break '+x.label:x.label,alternate:true}));
  if(p.kit.bunny)contacts.unshift({act:'kitCounter',mode:'untie',label:'Remove BUNNY TRAP'});
  const markers=Object.values(p.kit.marker).filter(x=>x.until>s.now).slice(-16);
  if(p.character==='queenpin'&&survivor(p)){
    for(const r of ROOMS)markers.push({label:r.name+' · '+(roomOpen(s,r.id)?'open':'locked')});
  }
  if(p.character==='remnant'&&!survivor(p))markers.push(...Object.values(w.interacted).filter(t=>same(p,t)&&distance(p,t)<tuning(s).sigilReach).slice(-6));
  if(p.character==='occultist')markers.push(...w.sigils.filter(t=>!t.destroyed&&same(p,t)).map(t=>({label:'SIGIL · '+t.room,...at(t)})));
  return {kit:matching?projected:[],targets:available,contacts,markers,charges:p.kit.charges,compound:!!p.kit.compound,
    crouch:p.kit.crouch, carrying:!!p.kit.carry, carried:!!p.kit.carriedBy, fake:!!p.kit.fake, muffled:p.kit.muffledUntil>s.now,
    speed:kitPace(s,p)};
}
export function visibleKitObjects(s,p){
  if(!v6(s))return [];
  const w=s.kitWorld;
  const fields=w.fields.filter(f=>same(p,f)&&(f.owner===p.id||
    (!['rabbitTrap','fakeTrap','doorTimer','camera','noise','timer','blood','decoy'].includes(f.kind)&&visibleTo(s,p,f))||
    f.kind==='camera'&&near(s,p,f,1.5)));
  const visible=[...fields,...w.projectiles.filter(f=>same(p,f)&&visibleTo(s,p,f)).map(f=>({...f,kind:'projectile'})),...w.sigils.filter(f=>!f.destroyed&&same(p,f)&&
    (visibleTo(s,p,f)||p.character==='occultist'&&distance(p,f)<tuning(s).sigilReach)),
    ...Object.values(w.barricades).filter(f=>atEntrance(s,p,f)||visibleTo(s,p,f))];
  return visible.map(f=>({id:f.id,...at(f),kind:f.kind,
    kindFx:f.light?'light':undefined,radius:f.radius??.2,color:f.color,room:f.room,expires:Number.isFinite(f.expires)?f.expires:null,
    apparition:f.apparitionUntil>s.now}));
}
export function visibleDecoys(s,p){
  if(!s.kitWorld)return [];
  return s.kitWorld.fields.filter(f=>f.kind==='decoy'&&f.owner!==p.id&&visibleTo(s,p,f)).map(f=>({
    id:f.id,character:'ghost',...at(f),vx:0,vz:0,facing:0,aim:0,health:'INJURED',carried:false,
    flash:false,action:null,attack:null,revealed:false,
  }));
}
export function applyKitDeaths(s,p,h){
  if(p.kit&&p.status.OVERDOSE?.until<=s.now){
    cure(p);
    if(standing(p))h.down(s,p,'ØVERDØSE');
  }
}

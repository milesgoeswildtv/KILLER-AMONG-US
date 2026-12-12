import { shuffle } from '../../../../server/random.js';
import { FINISHED_STATES } from '../shared/config.js';
import { GENERATORS, SPAWNS, SOLIDS, blocked, contains, distance, point, roomAt, roomOpen, visibleTo } from '../shared/world.js';
import { route } from './navigation.js';

function spread(candidates,count,min){
  const selected=[];
  for(const candidate of candidates){
    if(selected.every(other=>distance(candidate,other)>=min))selected.push(candidate);
    if(selected.length===count)return selected;
  }
  return null;
}

export function blackoutSpawns(rules,killer,random){
  const world={rules,gates:{},generators:{},contracted:false};
  const candidates=(rules.validSpawnLocations??SPAWNS).filter(p=>p.floor==='L0'&&
    roomOpen(world,roomAt(p.floor,p.x,p.z))&&!blocked(world,p,p.x,p.z)&&
    !SOLIDS.some(solid=>contains(solid,p.x,p.z,rules.radius)));
  const count=rules.seats-1;
  let safe;
  for(let attempt=0;attempt<=rules.maxSpawnAttempts;attempt++){
    const ordered=attempt===rules.maxSpawnAttempts?candidates:shuffle(candidates,random);
    for(const hunter of ordered){
      const others=spread(ordered.filter(p=>p!==hunter&&distance(p,hunter)>=rules.killerMinSpawnDistance),
        count,rules.survivorMinSpawnDistance);
      if(!others)continue;
      safe??={hunter,others};
      // Euclidean distance is a conservative lower bound. Check a real route
      // to the nearest seat so an otherwise valid spawn is not overly remote.
      const closest=others.reduce((a,b)=>distance(a,hunter)<=distance(b,hunter)?a:b);
      if(distance(closest,hunter)>32)continue;
      const path=route(world,hunter,closest,.45);
      if(path&&path.distance<=48){
        safe={hunter,others};
        attempt=rules.maxSpawnAttempts;
        break;
      }
    }
  }
  if(!safe)return null;
  const selected=[...safe.others];
  selected.splice(killer,0,safe.hunter);
  return selected;
}

export function movementMultiplier(state,player){
  if(!state.rules.blackout)return state.outcome==='survivor'?state.rules.survivorSpeed:
    state.outcome==='killer'&&player.role==='Killer'?state.rules.killerSpeed:1;
  const rules=state.rules;
  if(player.role!=='Killer')return rules.survivorBaseSpeed;
  const levels=rules.chaseMultipliers;
  const index=Math.min(levels.length-1,Math.floor(((player.chase?.elapsed??0)+1e-6)/rules.chaseStep));
  return index===0?rules.killerBaseSpeed:levels[index];
}

export function advanceChase(state,killer,survivors){
  const chase=killer.chase;
  const present=killer.bot||state.now-killer.seenAt<9;
  const visible=present&&survivors.some(p=>p.hp>0&&!FINISHED_STATES.includes(p.health)&&visibleTo(state,killer,p));
  if(chase.lostAt!==null&&state.now-chase.lostAt+1e-6>=state.rules.chaseGrace){
    chase.elapsed=0;
    chase.lostAt=null;
  }
  if(visible){
    if(chase.visible)chase.elapsed=Math.min(chase.elapsed+state.dt,(state.rules.chaseMultipliers.length-1)*state.rules.chaseStep);
    chase.lostAt=null;
  }else if(chase.visible)chase.lostAt=state.now;
  chase.visible=visible;
}

export function paranoia(state,hunter,survivor){
  const entered=survivor.paranoia;
  const range=state.rules.paranoiaRadius+(entered?state.rules.paranoiaExitBuffer:0);
  return !FINISHED_STATES.includes(survivor.health)&&(survivor.hp>0||survivor.health==='DOWN')&&
    hunter.hp>0&&hunter.floor===survivor.floor&&distance(hunter,survivor)<=range;
}

export function attackFor(state,player){
  return state.rules.characterAttacks[player.character]??state.rules.basicAttack;
}

export const insideAfterhours=p=>roomAt(p.floor,p.x,p.z)==='after';
export const afterhoursPatient=p=>insideAfterhours(p)&&['INCAPACITATED','REVIVABLE','REVIVING'].includes(p.health);

export function newSkill(state,id,random){
  const {x,z}=GENERATORS[id];
  const angle=random()*2*Math.PI, radius=Math.sqrt(random())*state.rules.skillCheckRadius;
  return {
    id:crypto.randomUUID(),generator:id,expires:state.now+state.rules.skillCheckResponseTime,
    ...point(x+Math.cos(angle)*radius,z+Math.sin(angle)*radius),
  };
}

export function nextSkillAt(state,random=Math.random){
  const {skillCheckMinInterval:min,skillCheckMaxInterval:max}=state.rules;
  return state.now+min+(max-min)*random();
}

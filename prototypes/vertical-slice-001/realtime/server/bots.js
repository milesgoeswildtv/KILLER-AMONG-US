import {
  AFTER_OVERRIDE, EXITS, GENERATORS, SPAWNS, distance, fullPower, lineClear, powered, protectedGenerator, visibleTo,
} from '../shared/world.js';
import { route } from './navigation.js';
import { afterhoursPatient, attackFor } from './blackout.js';

const brains=new WeakMap();
const generators=Object.entries(GENERATORS).map(([id,at])=>({id,at,reach:1.55,act:'interact',kind:'repair'}));
const exits=Object.entries(EXITS).map(([id,at])=>({id,at,reach:.72,act:'interact',kind:'extract'}));
const patrol=SPAWNS.map((at,index)=>({id:'patrol:'+index,at,reach:.55}));
const yawTo=(p,t)=>Math.atan2(t.x-p.x,t.z-p.z);
const nearest=(goals,p)=>goals.reduce((best,goal)=>!best||distance(p,goal.at)<distance(p,best.at)?goal:best,null);
const closeTo=(s,bot,goal)=>distance(bot,goal.at)<=goal.reach&&(!goal.act||lineClear(s,bot,goal.at));

function repairGoal(s,bot){
  let best=null,score=Infinity;
  for(const goal of generators){
    if(powered(s,goal.id))continue;
    const assigned=s.players.filter(p=>p!==bot&&p.hp>0&&(p.action?.id===goal.id||
      !p.action&&brains.get(p)?.goal?.id===goal.id&&brains.get(p)?.goal?.kind==='repair')).length;
    if(assigned>=s.rules.repairContributors)continue;
    const value=distance(bot,goal.at)-assigned*10-s.generators[goal.id].progress/s.rules.repair*15;
    if(value<score){best=goal;score=value;}
  }
  return best;
}

function survivorGoal(s,bot,seen){
  const rescue=nearest(seen.filter(player=>(player.health==='DOWN'||s.rules.blackout&&player.health==='REVIVABLE')&&
    !s.players.some(p=>p!==bot&&['field','secondary'].includes(p.action?.kind)&&p.action.id===player.id))
    .map(player=>({id:player.id,at:player,reach:1.35,act:'revive'})),bot);
  if(rescue)return rescue;
  if(s.rules.blackout&&s.contracted&&!s.afterOpen&&s.players.some(afterhoursPatient))
    return {id:'after-override',kind:'afterOverride',act:'interact',reach:1.1,at:AFTER_OVERRIDE};
  if(fullPower(s)){
    const eligible=exits.filter(goal=>goal.id==='A'||s.outcome==='survivor');
    const open=eligible.filter(goal=>s.exits[goal.id].open);
    return nearest(open.length?open:eligible,bot);
  }
  return repairGoal(s,bot);
}

function killerGoal(s,bot,brain,seen,act){
  const injured=nearest(seen.filter(p=>s.rules.blackout?p.role==='Survivor'&&p.hp>0:p.health==='INJURED')
    .map(p=>({id:p.id,at:p,reach:(s.rules.blackout?attackFor(s,bot).range:s.rules.attackRange)*.8})),bot);
  if((s.rules.blackout||s.outcome)&&injured&&s.now>=(bot.cooldowns.attack??0)){
    if(distance(bot,injured.at)>injured.reach)return injured;
    bot.aim=yawTo(bot,injured.at);
    act({act:'attack'});
    return null;
  }
  const witness=nearest(seen.filter(p=>p.hp>0).map(p=>({at:p})),bot);
  if(witness&&distance(bot,witness.at)<5&&s.now>=(bot.cooldowns.trap??0)){
    bot.aim=yawTo(bot,witness.at);
    act({act:'trap',trap:'damage'});
  }
  const previous=brain.goal;
  if(!s.outcome){
    const isolated=nearest(generators.filter(goal=>powered(s,goal.id)&&!protectedGenerator(s,goal.id)),bot);
    if(isolated&&distance(bot,isolated.at)<1.55&&s.now>=(bot.cooldowns.sabotage??0)){
      act({act:'sabotage',id:isolated.id});
      return null;
    }
    const repair=repairGoal(s,bot);
    if(repair)return repair;
  }
  if(previous?.id.startsWith('patrol:')&&distance(bot,previous.at)>previous.reach)return previous;
  const step=Math.floor((s.now-s.startedAt)/22)+s.players.indexOf(bot)*3;
  return patrol[(step+1)%patrol.length];
}

function steer(s,bot,path,submit,paceFor){
  while(path?.length&&distance(bot,path[0])<.045)path.shift();
  const next=path?.[0];
  const pace=paceFor(s,bot,false)*s.dt;
  const gap=next?distance(bot,next):0;
  const scale=gap?1/Math.max(gap,pace):0;
  const axis=value=>Math.max(-1,Math.min(1,value*scale));
  submit(s,bot,{seq:bot.inputSeq+1,x:next?axis(next.x-bot.x):0,z:next?axis(bot.z-next.z):0,yaw:0,aim:null,sprint:false});
}

export function advanceBots(s,submit,command,paceFor){
  // Spread route searches across ticks and keep paths out of persisted match state.
  let mayPlan=true;
  for(const bot of s.players){
    if(!bot.bot||bot.hp<=0||bot.health==='ESCAPED')continue;
    let brain=brains.get(bot);
    if(brain?.match!==s.matchId){
      brain={match:s.matchId,decideAt:0,planAt:0};
      brains.set(bot,brain);
    }
    const act=message=>{
      try{command(s,bot,message);}
      catch(error){if(!error.status)throw error;}
    };
    if(s.rules.blackout&&bot.skillCheck&&bot.skillCheck.expires-s.now<1.65)act({act:'skillCheck',id:bot.skillCheck.id});
    if(bot.action||bot.attack||bot.status.STUNNED||bot.status.CRIPPLED){
      brain.path=null;
      steer(s,bot,null,submit,paceFor);
      continue;
    }
    if(s.now>=brain.decideAt){
      brain.decideAt=s.now+.36;
      if(s.rules.blackout&&!bot.flash)act({act:'flash'});
      const seen=s.players.filter(p=>p!==bot&&p.health!=='DEAD'&&p.health!=='ESCAPED'&&visibleTo(s,bot,p));
      const goal=bot.role==='Survivor'?survivorGoal(s,bot,seen):killerGoal(s,bot,brain,seen,act);
      if(goal?.id!==brain.goal?.id){
        brain.path=null;
        brain.planAt=0;
      }
      brain.goal=goal;
      if(bot.action||bot.attack)brain.path=null;
      if(goal?.act&&closeTo(s,bot,goal)){
        act({act:goal.act,id:goal.id,kind:goal.kind});
        brain.path=null;
      }
    }
    const goal=brain.goal;
    if(goal&&!bot.action&&!bot.attack&&!closeTo(s,bot,goal)&&mayPlan&&s.now>=brain.planAt&&
      (!brain.path?.length||distance(goal.at,brain.destination)>.85||Math.hypot(bot.vx,bot.vz)<.05&&s.now>=brain.stuckAt)){
      mayPlan=false;
      brain.path=route(s,bot,goal.at,goal.reach*.82,{interaction:Boolean(goal.act)})?.path;
      brain.destination={x:goal.at.x,z:goal.at.z};
      brain.planAt=s.now+.7;
      brain.stuckAt=s.now+.7;
    }
    steer(s,bot,brain.path,submit,paceFor);
  }
}

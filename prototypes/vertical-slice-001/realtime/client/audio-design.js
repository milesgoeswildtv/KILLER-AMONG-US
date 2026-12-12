import { GENERATORS, generatorRoom, lineClear, roomAt } from '../shared/world.js';

export const BUSES={master:.78,music:.53,ambience:.7,machinery:.8,effects:.85,character:.82,interface:.72,communication:.78};
export const PROFILES=['headphones','speakers','night'];
export const STEMS=['drone','dissonance','texture','pulse','tension','lockdown','urgency'];
export const SCORE_LOOP=16;
const beds={
  vault:[.32,.30,.10],control:[.24,.30,.08],high:[.24,.24,.15],after:[.36,.33,.15],
  casino:[.25,.34,.17],kitchen:[.28,.23,.11],workshop:[.38,.31,.13],office:[.20,.18,.07],
  back:[.25,.20,.11],underbelly:[.36,.69,.30],gallery:[.26,.33,.12],
};

export function scoreLevels(state,panel){
  const levels=[.52,0,.09,0,0,0,0];
  if(!state)return levels;
  if(state.phase==='lobby')return [.61,.05,.13,0,0,0,0];
  if(state.phase==='loading')return [.60,.13,.16,.12,0,0,0];
  if(state.phase==='finished')return [.24,.12,0,0,0,0,0];
  const me=state.me;
  const online=Object.values(state.generators??{}).filter(g=>g.online).length;
  levels[1]=.10+(state.lighting===3?.27:0);
  levels[2]=.12+online*.053;
  levels[3]=online===4?.19:.045*online;
  if(me?.floor==='B1'){levels[1]+=.15;levels[2]+=.2;}
  if(me?.intelligence?.length||panel==='Objectives & intelligence')levels[4]=.15;
  if(me?.health==='INJURED'||me?.lastChance){levels[1]+=.075;levels[4]+=.15;}
  if(me?.health==='DOWN'){levels[0]=.39;levels[3]=.34;levels[4]=.27;}
  if(state.outcome==='survivor'){levels[5]=.23;levels[1]*=.62;levels[3]+=.11;}
  if(state.outcome==='killer'){levels[5]=.49;levels[1]+=.17;levels[3]+=.18;}
  if(state.outcome==='blackout'){levels[5]=.43;levels[1]+=.11;levels[3]+=.18;}
  const remaining=state.deadline-state.now;
  if(me?.action?.kind==='extract'||Object.values(state.exits??{}).some(exit=>exit.open))levels[6]=.34;
  if(remaining<120)levels[6]=Math.max(levels[6],.60*Math.max(0,1-remaining/120));
  if(me?.health==='DEAD'||me?.health==='ESCAPED')return [.29,.08,.04,0,0,0,0];
  return levels;
}

export function acousticProfile(me,state){
  if(!me?.floor)return null;
  const room=me.floor==='B1'?'underbelly':roomAt(me.floor,me.x,me.z)??'gallery';
  const [level,wet,delay]=beds[room];
  const generator=Object.keys(generatorRoom).find(id=>generatorRoom[id]===room);
  const energized=state.blackout?Boolean(me.illuminated):(state.lighting!==3&&(state.circuits?.[room]||
    state.generators?.[generator]?.online||['gallery','casino'].includes(room)));
  return {room,level,wet,delay,energized};
}

export function spatial(me,source,yaw,world,range){
  if(!me?.floor||source.floor&&source.floor!==me.floor)return {gain:0,pan:0,cutoff:650};
  const dx=source.x-me.x,dz=source.z-me.z;
  const distance=Math.hypot(dx,dz);
  const clear=!world||lineClear(world,me,{...source,floor:me.floor});
  return {
    gain:Math.max(0,1-distance/range)**1.45*(clear?1:.37),
    pan:Math.max(-.83,Math.min(.83,(dx*Math.cos(yaw)-dz*Math.sin(yaw))/Math.max(3,distance)))*(clear?1:.4),
    cutoff:clear?17000:760,
  };
}

export const GENERATOR_SOURCES=Object.entries(GENERATORS);

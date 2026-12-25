import { GATES, LOOT, ROOMS } from '../shared/world.js';
import plan from '../../production/hq-blueprint.json' with {type:'json'};

const crew=['hellbunny','raven','firestarter','toxicologist','disruptor','occultist'];
const cases=Object.fromEntries(ROOMS.map(room=>[room.id,LOOT.find(t=>t.room===room.id)]));
export const scenes=['empty','casino-1','casino-2','casino-6','workshop','blackout','fire','underbelly','lockdown','abilities','headquarters'];
const centers={
  casino:[35,31.5],workshop:[10,46.6],blackout:[12,46.6],fire:[cases.workshop.x+.62,cases.workshop.z],
  underbelly:[20,28.6],lockdown:[35,31.5],abilities:[35,31.5],
};
function mapReview(scenario){
  const [, ,area,mode]=scenario.split('-');
  const room=ROOMS.find(entry=>entry.id===area);
  const annex=area==='eastannex'?plan.annexes[0]:area==='southannex'?plan.annexes[1]:null;
  const floor=area.startsWith('underbelly')?'B1':'L0';
  const [x,z]=room?[(room.rect.x1+room.rect.x2)*.5,(room.rect.z1+room.rect.z2)*.5]:
    annex?[(annex.bounds[0]+annex.bounds[2])*.5,(annex.bounds[1]+annex.bounds[3])*.5]:
    area==='underbellyeast'?[57,38]:area==='underbellysouth'?[25,59]:floor==='B1'?[20.12,23.8]:[20.18,18.6];
  const aim=floor==='B1'?0:area==='vault'?2.35:1.10;
  const powered=mode==='powered';
  const closed=mode==='lockdown';
  const me={id:'viewer',character:'disruptor',role:'Survivor',health:'HEALTHY',x,z,floor,aim,
    facing:aim,flash:mode==='beam',vx:0,vz:0};
  const quadrants=Object.fromEntries(['NW','NE','SW','SE'].map(id=>[id,powered||closed]));
  const lockedRooms=Object.fromEntries(['control','after','kitchen','office'].map(id=>[id,!closed]));
  return ()=>({
    matchId:scenario,phase:'active',now:5000,me,actors:[],blackout:true,lighting:powered?0:closed?1:3,
    quadrants,rooms:lockedRooms,gates:GATES.map(g=>({id:g.id,state:'closed',until:null})),
    generators:Object.fromEntries(Object.entries(quadrants).map(([id,online])=>[id,{online}])),
    exits:{A:{open:false,eligible:true}},loot:[],items:[],traps:[],beamPatches:[],contracted:closed,
  });
}
export function fixture(scenario,count=6){
  const now=5000;
  if(scenario.startsWith('hq-room-'))return mapReview(scenario);
  if(scenario.startsWith('vault-')){
    const mode=scenario.split('-')[1];
    const stress=mode==='six';
    const hero=mode==='heropower'||mode==='herobeam';
    const powered=mode==='powered'||mode==='heropower'||stress;
    const actor=(id,character,x,z,aim,flash=false)=>({id,character,x,z,aim,flash,floor:'L0',
      role:'Survivor',health:'HEALTHY',vx:0,vz:0,facing:aim});
    const doorway=mode==='door';
    const me=hero?actor('viewer','queenpin',11.35,8.22,powered?.43:1.25,!powered):
      doorway?actor('viewer','disruptor',15.83,11,1.57,true):
      actor('viewer','disruptor',11.95,8.10,2.76,mode==='beam'||stress);
    const actors=hero?[actor('partner','hellbunny',13.30,8.85,.58)]:
      powered?[actor('patrol','queenpin',11.78,6.86,1.12),
      actor('repair','hellbunny',8.62,7.76,.58)]:[];
    if(stress){
      actors.push(actor('east','raven',13.05,8.89,.48),actor('west','toxicologist',9.60,7.15,.48),
        {...actor('south','occultist',11.38,10.31,.48),role:'Killer'});
    }
    const snapshot={matchId:scenario,phase:'active',now,me,actors,blackout:true,lighting:powered?0:3,
      quadrants:{NW:powered,NE:false,SW:false,SE:false},rooms:{},gates:[],
      generators:{NW:{online:powered}},exits:{A:{open:false,eligible:true}},loot:[],items:[],traps:[],
      beamPatches:[],contracted:false};
    if(!stress)return ()=>snapshot;
    const start=[me,...actors].map((rec,index)=>({rec,x:rec.x,z:rec.z,phase:index*.91}));
    return tick=>{
      snapshot.now=now+tick;
      for(const {rec,x,z,phase} of start){
        const angle=tick*1.8+phase;
        rec.x=x+.38*Math.sin(angle);rec.z=z+.31*Math.cos(angle);
        rec.vx=.684*Math.cos(angle);rec.vz=-.558*Math.sin(angle);
        rec.facing=Math.atan2(rec.vx,rec.vz);
      }
      me.aim=2.76+.35*Math.sin(tick*.9);
      return snapshot;
    };
  }
  const floor=scenario==='underbelly'?'B1':'L0';
  const studio=scenario.startsWith('studio-');
  const state=studio?scenario.slice(7):scenario;
  const author=(i,x,z)=>({id:'actor-'+i,character:studio?['queenpin','hellbunny','queenpin','hellbunny'][i%4]:crew[i],
    role:(studio?i>=2:i===5)?'Killer':'Survivor',x,z,floor,health:'HEALTHY',facing:1.45,vx:studio?0:1.7,vz:studio?0:.1,aim:studio?1.83:1.45,
    flash:['blackout','underbelly','lockdown'].includes(state)&&i<(studio?1:3)});
  const snapshot={matchId:'render-fixture',phase:'active',now,me:author(0,35,31),actors:[],lighting:0,rooms:{},
    gates:GATES.map(g=>({id:g.id,state:'open',until:null})),
    generators:Object.fromEntries(['NW','NE','SW','SE'].map(id=>[id,{online:true}])),
    exits:{A:{open:false,eligible:true},B:{open:false,eligible:false}},
    loot:[],items:[],traps:[],beamPatches:[],contracted:false,outcome:null};
  for(let i=1;i<count;i++)snapshot.actors.push(author(i,35,31));
  if(studio){
    const powered=state==='full'||state==='lockdown';
    snapshot.blackout=true;
    snapshot.quadrants={NW:powered,NE:powered,SW:powered,SE:powered||state==='partial'};
    for(const [id,generator] of Object.entries(snapshot.generators))generator.online=snapshot.quadrants[id];
    snapshot.lighting=state==='lockdown'?1:powered?0:3;
    snapshot.outcome=state==='lockdown'?'survivor':null;
  }
  if(['empty','blackout','lockdown','abilities','underbelly'].includes(scenario)){
    snapshot.blackout=true;
    snapshot.quadrants={NW:false,NE:false,SW:false,SE:false};
    snapshot.lighting=3;
  }
  if(scenario==='lockdown'){
    snapshot.lighting=1;snapshot.outcome='survivor';snapshot.contracted=true;
    snapshot.quadrants={NW:true,NE:true,SW:true,SE:true};
  }
  if(scenario==='abilities'){
    snapshot.quadrants.NE=true;
    snapshot.kitObjects=[
      {kind:'sigil',x:35,z:31.2,radius:.31},{kind:'smoke',x:36,z:32,radius:1.6},
      {kind:'toxin',x:33.9,z:30.7,radius:1},{kind:'glowstick',kindFx:'light',x:35.7,z:30.7,radius:2.5,color:0x62cdb2},
      {kind:'sensor',x:34.3,z:32.1,radius:.2},{kind:'projectile',x:34.5,z:31.3,radius:.2},
    ];
  }
  if(scenario==='fire')snapshot.loot.push({id:cases.workshop.id,burn:now-1,searched:true});
  const no=ROOMS.length;
  return tick=>{
    snapshot.now=now+tick;
    if(scenario==='empty'){
      snapshot.me=null;
      return snapshot;
    }
    const room=ROOMS[Math.floor(tick*1.5)%no];
    const [x,z]=scenario==='headquarters'?[(room.rect.x1+room.rect.x2)*.5,(room.rect.z1+room.rect.z2)*.5]:centers[scenario.split('-')[0]]??centers.casino;
    snapshot.me.x=x+Math.sin(tick*1.6)*.52;
    snapshot.me.z=z+Math.cos(tick*1.1)*.27;
    for(const [i,rec] of snapshot.actors.entries()){
      const angle=.53+i*1.2+tick*.17;
      rec.x=x+Math.cos(angle)*(floor==='B1'?.52:1.1);
      rec.z=z+Math.sin(angle)*1.1;
      if(scenario==='workshop'&&i===0)rec.action={kind:'repair',start:now};
    }
    if(scenario==='underbelly'){
      const g=snapshot.gates.find(g=>g.id==='west-rail');
      g.state=tick%4<2?'closing':'opening';
      g.until=snapshot.now+2-(tick%2);
    }
    if(scenario==='lockdown'){
      const rec=snapshot.actors[0];
      if(rec)rec.attack=tick%3<1.35?{x:rec.x,z:rec.z,yaw:1.45}:undefined;
    }
    if(scenario==='fire'&&tick>8)snapshot.loot[0].burn=snapshot.now-2;
    return snapshot;
  };
}

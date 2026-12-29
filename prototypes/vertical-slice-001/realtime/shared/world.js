import { perkValue } from './perk-effects.js';
import plan from '../../production/hq-blueprint.json' with {type:'json'};
import { CIRCUITS, RULES } from './config.js';

export const HQ_FOOTPRINT=plan.footprint;
export const pt=(x,z)=>({x,z});
export const rect=(x1,z1,x2,z2)=>({x1,z1,x2,z2});
export const point=(x,z,floor='L0')=>({x,z,floor});
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
export const contains=(r,x,z,pad=0)=>x>=r.x1-pad&&x<=r.x2+pad&&z>=r.z1-pad&&z<=r.z2+pad;
const getRect=coordinates=>rect(...coordinates);
export const ROOMS=plan.areas.map(area=>({...area,rect:getRect(area.bounds)}));
export const roomAt=(floor,x,z)=>floor==='L0'?ROOMS.find(room=>contains(room.rect,x,z))?.id??null:null;
const ANNEXES=(plan.annexes??[]).map(annex=>({...annex,rect:getRect(annex.bounds)}));
export const areaAt=(floor,x,z)=>floor==='B1'?'The Underbelly':[...ROOMS,...ANNEXES].find(room=>contains(room.rect,x,z))?.name??'HQ Galleries';
export const stepSurface=(floor,x,z)=>floor==='B1'?'concrete':
  ['workshop','kitchen','back'].includes(roomAt(floor,x,z))?'metal':'marble';

function strips(points,width){
  const half=width/2;
  return points.slice(1).map((b,i)=>{
    const a=points[i];
    if(a[0]!==b[0]&&a[1]!==b[1])throw Error('Architecture segment must be orthogonal');
    return rect(Math.min(a[0],b[0])-half,Math.min(a[1],b[1])-half,Math.max(a[0],b[0])+half,Math.max(a[1],b[1])+half);
  });
}
export const HATCHES=[
  {id:'north',label:'Control service hatch',x:31,z:11,door:'control'},
  {id:'vault',label:'Vault gallery hatch',x:20,z:11},
  {id:'salon',label:'High Roller gallery hatch',x:43,z:11},
  {id:'west',label:'Afterhours service hatch',x:20,z:30},
  {id:'east',label:'Kitchen service hatch',x:43,z:30},
  {id:'workshop',label:'Workshop service hatch',x:20,z:48},
  {id:'back',label:'Back Room service hatch',x:43,z:48},
  {id:'egress',label:'Emergency hatch',x:31,z:40,egress:true},
];
export const GATES=[
  {id:'north-west',x:25.5,z:11,axis:'x'},
  {id:'north-east',x:36.5,z:11,axis:'x'},
  {id:'west-rail',x:20,z:24,axis:'z'},
  {id:'east-rail',x:43,z:35.5,axis:'z'},
  {id:'south-rail',x:31,z:44,axis:'z'},
].map(g=>({...g,floor:'B1',bounds:g.axis==='x'?rect(g.x-.13,g.z-1.23,g.x+.13,g.z+1.23):rect(g.x-1.23,g.z-.13,g.x+1.23,g.z+.13)}));
const linesB1=[
  [[20,11],[31,11],[43,11]],[[20,30],[31,30],[43,30]],[[20,48],[31,48],[43,48]],
  [[20,11],[20,30],[20,48]],[[31,11],[31,30],[31,48]],[[43,11],[43,30],[43,48]],
  ...(plan.underbellyAdditions??[]),
];
function cellMesh(rectangles){
  const xs=[...new Set(rectangles.flatMap(r=>[r.x1,r.x2]))].sort((a,b)=>a-b);
  const zs=[...new Set(rectangles.flatMap(r=>[r.z1,r.z2]))].sort((a,b)=>a-b);
  const grid=[];
  for(let i=0;i<xs.length-1;i++){
    grid[i]=[];
    for(let j=0;j<zs.length-1;j++){
      if(rectangles.some(r=>contains(r,(xs[i]+xs[i+1])/2,(zs[j]+zs[j+1])/2)))grid[i][j]=true;
    }
  }
  const edges=[], tiles=[];
  function edge(axis,at,from,to){edges.push({axis,at,from,to});}
  for(let i=0;i<xs.length-1;i++)for(let j=0;j<zs.length-1;j++){
    if(!grid[i][j])continue;
    tiles.push(rect(xs[i],zs[j],xs[i+1],zs[j+1]));
    if(!grid[i-1]?.[j])edge('z',xs[i],zs[j],zs[j+1]);
    if(!grid[i+1]?.[j])edge('z',xs[i+1],zs[j],zs[j+1]);
    if(!grid[i][j-1])edge('x',zs[j],xs[i],xs[i+1]);
    if(!grid[i][j+1])edge('x',zs[j+1],xs[i],xs[i+1]);
  }
  edges.sort((a,b)=>a.axis.localeCompare(b.axis)||a.at-b.at||a.from-b.from);
  const walls=[];
  for(const e of edges){
    const previous=walls.at(-1);
    if(previous&&e.axis===previous.axis&&e.at===previous.at&&Math.abs(e.from-previous.to)<.0001&&e.to-previous.from<=6)previous.to=e.to;
    else walls.push({...e});
  }
  return {tiles,walls,rectangles};
}

const rectanglesL0=[
  ...ROOMS.map(room=>room.rect),
  ...ANNEXES.map(annex=>annex.rect),
  ...plan.circulation.flatMap(route=>strips(route.line,route.width)),
  ...plan.connections.flatMap(line=>strips(line,1.9)),
  ...strips([[31,19],[31,11]],2.5),
];
export const FLOORS={L0:cellMesh(rectanglesL0),B1:cellMesh(linesB1.flatMap(line=>strips(line,2.42)))};
export const GENERATORS={NW:point(8.8,8.6),NE:point(55.5,9.5),SW:point(9.4,46.8),SE:point(55.5,46.2)};
export const generatorRoom={NW:'vault',NE:'high',SW:'workshop',SE:'back'};
export const EXITS={A:point(35,30.8),B:point(37,51.7)};
export const TERMINAL=point(30.2,48.0);
export const PANEL=point(36.1,12.5);
export const RECOVERY=point(11.5,33.9);
export const AFTER_OVERRIDE=point(17.72,29);
export const VALID_SPAWN_LOCATIONS=[
  [20,10],[43,10],[20,23],[43,24],[20,34],[43,35],[20,48],[43,48],
  [10,19],[52,19],[10,40],[52,40],[7.6,12.4],[55.5,13.5],[8,50.6],[56,52.5],[27,57],[36,57],
].map(p=>point(...p));
export const SPAWNS=VALID_SPAWN_LOCATIONS;
const labelFor={
  after:['Bar cabinet','Booth compartment','DJ console','Lost property','Beverage cooler','Service drawer','Security terminal','Store cabinet','Coat storage','Staff station'],
  kitchen:['Prep station','Pantry cabinet','Staff locker','Refrigerator','Utility drawer','Service terminal','Dry store','Cleaning cabinet','Equipment shelf','Waste inspection'],
};
const sitePoints=room=>{
  const {x1,z1,x2,z2}=room.rect;
  const make=(i,j)=>point(x1+(x2-x1)*i,z1+(z2-z1)*j);
  return [[.17,.22],[.44,.22],[.71,.22],[.82,.38],[.19,.56],[.31,.71],[.54,.74],[.82,.66],[.24,.87],[.73,.87]].map(a=>make(...a));
};
export const SEARCH=Object.keys(labelFor).flatMap(room=>sitePoints(ROOMS.find(r=>r.id===room)).map((p,index)=>({...p,id:`${room}:${index}`,room,index,kind:'clue',label:labelFor[room][index]})));
export const LOOT=ROOMS.flatMap(room=>{
  const {x1,z1,x2,z2}=room.rect;
  return [[.11,.32],[.29,.12],[.68,.12],[.88,.52],[.47,.89],[.89,.82]].map(([u,v],i)=>({
    id:`loot:${room.id}:${i}`,room:room.id,kind:'loot',label:'Supply case',...point(x1+u*(x2-x1),z1+v*(z2-z1)),
  }));
});
const furniture={
  vault:['safe bank','security table','safe bank','cash trolley'],
  control:['server rack','control desk','server rack','monitor desk'],
  high:['private booth','gaming table','private booth','gaming table'],
  after:['bar','lounge booth','speaker cabinet','lounge booth'],
  casino:['roulette','gaming table','poker table','gaming table'],
  kitchen:['refrigerator','prep island','pantry rack','prep island'],
  workshop:['workbench','machine bay','tool cabinet','workbench'],
  office:['documents cabinet','executive desk','records cabinet','leather booth'],
  back:['supply rack','utility worktop','supply rack','worktop'],
};
const slots=[[.13,.09],[.40,.43],[.83,.13],[.72,.57]];
export const PROPS=ROOMS.flatMap(room=>{
  const {x1,x2,z1,z2}=room.rect;
  return furniture[room.id].map((type,i)=>{
    const [u,v]=slots[i],x=x1+(x2-x1)*u,z=z1+(z2-z1)*v;
    const tall=/rack|cabinet|refrigerator|safe/.test(type);
    return {type,room:room.id,x,z,w:tall?1.55:1.86,d:tall?.62:1.11,h:tall?1.93:/booth/.test(type)?1.36:1.03};
  });
});
export const SOLIDS=PROPS.map(p=>({...rect(p.x-p.w/2,p.z-p.d/2,p.x+p.w/2,p.z+p.d/2),h:p.h}));
export const STATIC_TARGETS=[
  ...Object.entries(GENERATORS).map(([id,p])=>({...p,id,kind:'repair',label:`Generator ${id}`})),
  ...Object.entries(EXITS).map(([id,p])=>({...p,id,kind:'extract',label:`Escape ${id}`})),
  {...TERMINAL,id:'identification',kind:'identify',label:'Confidential terminal'},
  {...PANEL,id:'electric',kind:'switch',label:'Emergency lighting'},
  {...PANEL,id:'tunnel-switch',kind:'tunnelSwitch',label:'Tunnel switch'},
  {...AFTER_OVERRIDE,id:'after-override',kind:'afterOverride',label:'Afterhours Øverride'},
  ...SEARCH,...LOOT,
  ...HATCHES.flatMap(h=>['L0','B1'].map(floor=>({...h,floor,kind:'hatch'}))),
  ...GATES.map(g=>({...g,kind:'gate',label:'Service gate'})),
];

export function powered(state,id){return (state.generators[id]?.progress??0)>=state.rules.repair;}
export const circuit=(state,room)=>CIRCUITS[room]?.every(id=>powered(state,id))??true;
export const fullPower=state=>Object.keys(GENERATORS).every(id=>powered(state,id));
export const protectedGenerator=(state,id)=>Object.values(CIRCUITS).some(pair=>pair.includes(id)&&pair.every(other=>powered(state,other)));
export function roomOpen(state,room){
  if(state.kitWorld?.locks?.[room])return false;
  if(state.rules?.blackout&&state.contracted&&CIRCUITS[room]){
    return room==='after'?state.afterOpen===true:state.kitWorld?.released?.[room]===true;
  }
  if(state.kitWorld?.permits?.[room]>state.now)return true;
  if(state.contracted&&CIRCUITS[room])return room==='office'&&state.outcome==='survivor'&&circuit(state,room);
  return circuit(state,room);
}
export const gateBlocks=state=>['closed','opening','override'].includes(state);
const CELL=4;
const gridKey=(x,z)=>x*10000+z;
const cellOf=coordinate=>Math.floor(coordinate/CELL);
const emptyBucket=[];
function spatialIndex(items){
  const grid=new Map();
  for(const item of items){
    for(let x=cellOf(item.x1);x<=cellOf(item.x2);x++)for(let z=cellOf(item.z1);z<=cellOf(item.z2);z++){
      const id=gridKey(x,z);
      let bucket=grid.get(id);
      if(!bucket){bucket=[];grid.set(id,bucket);}
      bucket.push(item);
    }
  }
  return grid;
}
const floorIndex=Object.fromEntries(Object.entries(FLOORS).map(([floor,f])=>[floor,spatialIndex(f.rectangles)]));
const contactIndex=spatialIndex(SOLIDS.map(s=>({...s,x1:s.x1-RULES.radius,z1:s.z1-RULES.radius,x2:s.x2+RULES.radius,z2:s.z2+RULES.radius,solid:s})));
function onFloor(grid,x,z){
  const entries=grid.get(gridKey(cellOf(x),cellOf(z)))??emptyBucket;
  for(const r of entries)if(contains(r,x,z))return true;
  return false;
}
export function blocked(state,player,x,z){
  const radius=state.rules?.radius??RULES.radius;
  const grid=floorIndex[player.floor];
  if(!grid||!onFloor(grid,x,z)||!onFloor(grid,x-radius,z)||!onFloor(grid,x+radius,z)||
      !onFloor(grid,x,z-radius)||!onFloor(grid,x,z+radius))return true;
  if(player.floor==='L0'){
    const room=roomAt(player.floor,x,z);
    const current=roomAt(player.floor,player.x,player.z);
    if(current==='after'&&room!==current&&state.rules?.blackout&&state.contracted&&!state.afterOpen)return true;
    if(room!==current&&state.kitWorld){
      if(state.kitWorld.locks?.[current]||state.kitWorld.cut?.[quadrantAt(player.x,player.z)]&&
        quadrantAt(player.x,player.z)!==quadrantAt(x,z))return true;
      if(state.contracted&&CIRCUITS[current]&&current!=='after'&&!state.kitWorld.released?.[current])return true;
    }
    if(state.kitWorld?.cut?.[quadrantAt(player.x,player.z)]&&quadrantAt(player.x,player.z)!==quadrantAt(x,z))return true;
    if(crossesBarricade(state,player,{x,z,floor:player.floor},radius))return true;
    if(room&&room!==current&&!roomOpen(state,room))return true;
    if(radius>RULES.radius)return SOLIDS.some(s=>contains(s,x,z,radius)&&!contains(s,player.x,player.z,radius-.035));
    const nearby=contactIndex.get(gridKey(cellOf(x),cellOf(z)))??emptyBucket;
    for(const {solid} of nearby)if(contains(solid,x,z,radius)&&!contains(solid,player.x,player.z,radius-.035))return true;
    return false;
  }
  return GATES.some(g=>gateBlocks(state.gates[g.id]?.state)&&contains(g.bounds,x,z,radius)&&!contains(g.bounds,player.x,player.z,radius-.035));
}
function segmentHits(a,b,s){
  let near=0,far=1;
  const dx=b.x-a.x,dz=b.z-a.z;
  if(Math.abs(dx)<1e-8){
    if(a.x<s.x1||a.x>s.x2)return false;
  }else{
    const entry=(s.x1-a.x)/dx,exit=(s.x2-a.x)/dx;
    near=Math.max(near,Math.min(entry,exit));far=Math.min(far,Math.max(entry,exit));
    if(near>far)return false;
  }
  if(Math.abs(dz)<1e-8){
    if(a.z<s.z1||a.z>s.z2)return false;
  }else{
    const entry=(s.z1-a.z)/dz,exit=(s.z2-a.z)/dz;
    near=Math.max(near,Math.min(entry,exit));far=Math.min(far,Math.max(entry,exit));
    if(near>far)return false;
  }
  return near<.999&&far>.001;
}
export const wallRect=w=>w.axis==='x'?rect(w.from,w.at-.06,w.to,w.at+.06):rect(w.at-.06,w.from,w.at+.06,w.to);
const WALLS=Object.fromEntries(Object.entries(FLOORS).map(([floor,data])=>[floor,spatialIndex(data.walls.map(wallRect))]));
function hitsWall(grid,a,b){
  const x1=cellOf(Math.max(0,Math.min(a.x,b.x))),x2=cellOf(Math.min(HQ_FOOTPRINT[0],Math.max(a.x,b.x)));
  const z1=cellOf(Math.max(0,Math.min(a.z,b.z))),z2=cellOf(Math.min(HQ_FOOTPRINT[1],Math.max(a.z,b.z)));
  for(let x=x1;x<=x2;x++)for(let z=z1;z<=z2;z++){
    const nearby=grid.get(gridKey(x,z))??emptyBucket;
    for(const wall of nearby)if(segmentHits(a,b,wall))return true;
  }
  return false;
}
function crossesBarricade(state,a,b,margin=0){
  return Object.values(state.kitWorld?.barricades??{}).some(door=>{
    const boundary=ROOMS.find(room=>room.id===door.room)?.rect;
    if(!boundary)return false;
    const alongZ=Math.abs(door.x-boundary.x1)<.01||Math.abs(door.x-boundary.x2)<.01;
    const r=alongZ?rect(door.x-.10,door.z-1.03,door.x+.10,door.z+1.03):
      rect(door.x-1.03,door.z-.10,door.x+1.03,door.z+.10);
    const extended=rect(r.x1-margin,r.z1-margin,r.x2+margin,r.z2+margin);
    return !contains(extended,a.x,a.z)&&segmentHits(a,b,extended);
  });
}
export function lineClear(state,a,b){
  if(a.floor!==b.floor)return false;
  const walls=WALLS[a.floor];
  if(!walls||hitsWall(walls,a,b))return false;
  if(a.floor==='B1')return !GATES.some(g=>gateBlocks(state.gates[g.id]?.state)&&segmentHits(a,b,g.bounds));
  if(crossesBarricade(state,a,b))return false;
  if(quadrantAt(a.x,a.z)!==quadrantAt(b.x,b.z)&&
     (state.kitWorld?.cut?.[quadrantAt(a.x,a.z)]||state.kitWorld?.cut?.[quadrantAt(b.x,b.z)]))return false;
  if(roomAt('L0',a.x,a.z)!==roomAt('L0',b.x,b.z)&&ROOMS.some(r=>!roomOpen(state,r.id)&&segmentHits(a,b,r.rect)))return false;
  return !SOLIDS.some(s=>s.h>=1.48&&segmentHits(a,b,s)&&!contains(s,a.x,a.z)&&!contains(s,b.x,b.z));
}

export function quadrantAt(x,z){return (z<30.5?'N':'S')+(x<32.5?'W':'E');}

export function illuminated(s,entity){
  if(entity.floor!=='L0')return false;
  const room=roomAt('L0',entity.x,entity.z);
  if(room&&CIRCUITS[room]&&!roomOpen(s,room))return false;
  return powered(s,quadrantAt(entity.x,entity.z));
}

export function flashlightCovers(s,source,entity){
  if(!source.flash||source.status?.BLINDED||source.floor!==entity.floor)return false;
  const dx=entity.x-source.x,dz=entity.z-source.z,d=Math.hypot(dx,dz);
  if(d>perkValue(s,source,'flashlightRange',s.rules.flashRange??13)||dx*Math.sin(source.aim??source.facing??0)+dz*Math.cos(source.aim??source.facing??0)<
    (s.rules.flashConeCos??.925)*d)return false;
  return lineClear(s,source,entity);
}

export function fieldLit(s,entity){
  return !!s.kitWorld?.fields?.some(f=>f.light&&f.expires>s.now&&f.floor===entity.floor&&distance(f,entity)<=f.radius&&lineClear(s,f,entity));
}
export function inDarkness(s,entity){
  return !illuminated(s,entity)&&!fieldLit(s,entity)&&!(entity.flash&&!entity.status?.BLINDED)&&
    !(s.players??[]).some(source=>source!==entity&&flashlightCovers(s,source,entity));
}
export function visibleTo(s,viewer,entity){
  if(viewer.floor!==entity.floor)return false;
  const blinded=Boolean(viewer.status?.BLINDED),d=distance(viewer,entity);
  if(s.rules.blackout){
    if(d>perkValue(s,viewer,'detectionRange',s.rules.flashRange)*(blinded?.5:1)&&
      d>perkValue(s,viewer,'flashlightRange',s.rules.flashRange)*(blinded?.5:1))return false;
    if(!lineClear(s,viewer,entity))return false;
    if(entity.status?.SHROUDED&&viewer.role!==entity.role)return false;
    return illuminated(s,entity)||fieldLit(s,entity)||(!blinded&&(flashlightCovers(s,viewer,entity)||flashlightCovers(s,entity,viewer)||
      (s.players??[]).some(source=>source!==viewer&&source!==entity&&flashlightCovers(s,source,entity))));
  }
  let range=s.lighting===3?s.rules.blackoutVisibility:viewer.floor==='B1'?s.rules.undergroundVisibility:s.rules.visibility;
  range=perkValue(s,viewer,'detectionRange',range);
  if(blinded)range*=.5;
  if(d>range){
    const dx=entity.x-viewer.x,dz=entity.z-viewer.z;
    if(blinded||!viewer.flash||d>perkValue(s,viewer,'flashlightRange',s.rules.flashRange)||Math.sin(viewer.aim)*dx+Math.cos(viewer.aim)*dz<.86*d)return false;
  }
  return lineClear(s,viewer,entity);
}

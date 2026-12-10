import { FLOORS, ROOMS, HATCHES, GATES, GENERATORS, EXITS, SPAWNS, LOOT, SEARCH, TERMINAL, PANEL, RECOVERY, PROPS, point } from '../shared/world.js';
import { CIRCUITS, RULES } from '../shared/config.js';
import { route, surveyWorld } from '../tests/navigation.mjs';

const world=surveyWorld({power:Object.keys(GENERATORS)});
const routes=[
  ['Workshop interior',point(7,49),point(15,49)],
  ['Workshop to Casino',GENERATORS.SW,EXITS.A],
  ['Vault to High Roller',GENERATORS.NW,GENERATORS.NE],
  ['Opposite corners',GENERATORS.NW,GENERATORS.SE],
  ['West gallery to east gallery',point(20,30),point(43,30)],
  ['Underbelly west to east fork',point(20,30,'B1'),point(43,30,'B1')],
  ['Vault hatch to Back Room hatch',point(20,11),point(43,48)],
  ['Vault hatch to Back Room hatch, Underbelly',point(20,11,'B1'),point(43,48,'B1')],
].map(([name,a,b])=>{const r=route(world,a,b);return {name,distance:r?.distance,walkingSeconds:r?.distance/RULES.walk,path:r?.path};});
const floorArea=Object.fromEntries(Object.entries(FLOORS).map(([k,f])=>[k,f.tiles.reduce((sum,r)=>sum+(r.x2-r.x1)*(r.z2-r.z1),0)]));
console.log(JSON.stringify({revision:'0.3–0.4',width:65,depth:61,units:'metre',floorArea,rooms:ROOMS,floors:FLOORS,
  circuits:CIRCUITS,hatches:HATCHES,gates:GATES,generators:GENERATORS,extraction:EXITS,spawns:SPAWNS,loot:LOOT,
  intelligence:SEARCH,terminal:TERMINAL,panel:PANEL,recovery:RECOVERY,furniture:PROPS,routes},null,2));

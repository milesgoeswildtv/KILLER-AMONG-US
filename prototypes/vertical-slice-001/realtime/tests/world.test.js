import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXITS, GATES, GENERATORS, HATCHES, LOOT, SEARCH, SPAWNS, TERMINAL, point } from '../shared/world.js';
import { coordinates } from '../server/match.js';
import { route, surveyWorld } from './navigation.mjs';

test('every spawn reaches all four corner generators before circuits are powered',()=>{
  const world=surveyWorld();
  for(const spawn of SPAWNS)for(const [id,goal] of Object.entries(GENERATORS)){
    assert.ok(route(world,spawn,goal,1.3),id+' from '+JSON.stringify(spawn));
  }
});

test('full circuit access reaches every loot and clue station and both extraction points',()=>{
  const world=surveyWorld({power:Object.keys(GENERATORS),outcome:'survivor'});
  const center=point(32,30);
  for(const goal of [...LOOT,...SEARCH,EXITS.A,EXITS.B,TERMINAL]){
    assert.ok(route(world,center,goal,1.15),JSON.stringify(goal));
  }
});

test('closed sectors preserve extraction circulation and each underground hatch retains emergency egress',()=>{
  const all=Object.keys(GENERATORS);
  const contracted=surveyWorld({power:all,contracted:true,outcome:'survivor'});
  for(const goal of Object.values(EXITS))assert.ok(route(contracted,point(20,48),goal));
  const initial=surveyWorld({power:all,closed:GATES.map(g=>g.id)});
  const emergency=HATCHES.find(h=>h.egress);
  for(const hatch of HATCHES)assert.ok(route(contracted,point(hatch.x,hatch.z,'B1'),point(emergency.x,emergency.z,'B1')));
  assert.ok(route(initial,point(20,30,'B1'),point(43,30,'B1')));
});

test('authoritative controller follows planned routes and records travel times',t=>{
  const world=surveyWorld({power:Object.keys(GENERATORS)});
  const measurements=[
    ['Workshop interior',point(7,49),point(15,49)],
    ['Workshop to Casino',GENERATORS.SW,EXITS.A],
    ['Vault to High Roller',GENERATORS.NW,GENERATORS.NE],
    ['Opposite corners',GENERATORS.NW,GENERATORS.SE],
    ['West gallery to east gallery',point(20,30),point(43,30)],
    ['Underbelly west to east fork',point(20,30,'B1'),point(43,30,'B1')],
  ];
  for(const [name,start,end] of measurements){
    const path=route(world,start,end);
    assert.ok(path,name);
    const p={...path.path[0],hp:2,health:'HEALTHY',status:{},role:'Survivor'};
    let secs=0;
    for(const next of path.path.slice(1)){
      for(let i=0;i<8;i++){
        const x=next.x-p.x,z=next.z-p.z,dist=Math.hypot(x,z);
        if(dist<.002)break;
        const dt=Math.min(.04,dist/2.5);
        coordinates(world,p,{x:x/dist,z:-z/dist,yaw:0},dt,false);
        secs+=dt;
      }
      assert.ok(Math.hypot(next.x-p.x,next.z-p.z)<.024,name);
    }
    t.diagnostic(name+', '+secs.toFixed(1)+' s, '+path.distance.toFixed(1)+' m');
  }
});

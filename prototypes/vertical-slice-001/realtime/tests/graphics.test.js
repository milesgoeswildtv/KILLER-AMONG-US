import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptiveResolution,graphicsOptions,playable30,renderClock } from '../client/graphics.js';
import { frameMeter } from '../client/diagnostics.js';
import { blackoutLighting } from '../client/blackout-light.js';
import { buildRegions } from '../client/region.js';
import { BoxGeometry, Group, MeshBasicMaterial, OrthographicCamera } from 'three';

test('graphics settings migrate old profiles and reject invalid numeric overrides',()=>{
  assert.equal(graphicsOptions({preset:'standard'}).preset,'medium');
  assert.equal(graphicsOptions({preset:'performance'}).fps,0);
  assert.equal(graphicsOptions({preset:'performance'}).adaptive,true);
  assert.equal(graphicsOptions({preset:'custom',adaptive:false,fps:120}).adaptive,false);
  assert.equal(graphicsOptions({preset:'compatibility'}).fps,30);
  assert.equal(graphicsOptions({preset:'low'}).haze,'off');
  assert.equal(graphicsOptions({preset:'medium'}).surfaces,'medium');
  assert.equal(graphicsOptions({preset:'high'}).haze,'light');
  assert.equal(graphicsOptions({preset:'ultra'}).grade,'cinema');
  const custom=graphicsOptions({preset:'custom',scale:.1,dpr:Infinity,fps:-1,textures:'arbitrary'});
  assert.equal(custom.scale,.5);
  assert.equal(custom.dpr,1);
  assert.equal(custom.fps,0);
  assert.equal(custom.textures,'standard');
});

test('display-refresh mode permits high refresh and a 30 FPS cap preserves elapsed time',()=>{
  const clock=renderClock();
  let drawn=0,elapsed=0;
  for(let i=0;i<144;i++)if(clock.next(i*1000/144)!==null)drawn++;
  assert.equal(drawn,144);
  clock.reset();
  drawn=0;
  for(let i=0;i<144;i++){
    const frame=clock.next(i*1000/144,30);
    if(frame!==null){drawn++;elapsed+=frame;}
  }
  assert.equal(drawn,30);
  assert.ok(elapsed>=950&&elapsed<1000);
});

test('adaptive scaling degrades on sustained slow frames, limits scale, and recovers slowly',()=>{
  const controller=adaptiveResolution(),slow=Array(48).fill(42),fast=Array(48).fill(14);
  controller.reset(0,.85);
  assert.equal(controller.update(1200,slow),.85);
  assert.ok(controller.update(2600,slow)<.8);
  for(let i=2;i<=10;i++)controller.update(2600*i,slow);
  assert.equal(controller.update(28600,slow),.5);
  for(let i=12;i<=14;i++)assert.equal(controller.update(2600*i,fast),.5);
  assert.equal(controller.update(39000,fast),.55);
});

test('the 30 FPS benchmark requires low frame times as well as average FPS',()=>{
  assert.equal(playable30({fps:30,p95Ms:34,p99Ms:44}),true);
  assert.equal(playable30({fps:40,p95Ms:46,p99Ms:66}),false);
  assert.equal(playable30({fps:30,p95Ms:34,p99Ms:60}),false);
  assert.equal(playable30({fps:28,p95Ms:35,p99Ms:50}),false);
  assert.equal(playable30({fps:null,p95Ms:null,p99Ms:null}),false);
});

test('frame reports keep stalls, calculate 1% lows and clear across context recovery',()=>{
  const meter=frameMeter();
  for(let i=0;i<99;i++)meter.sample(16,2);
  meter.sample(220,15);
  const result=meter.summary();
  assert.ok(result.average<62);
  assert.equal(result.low,1000/220);
  assert.equal(result.history.at(-1),220);
  assert.ok(result.cpu>2);
  meter.reset();
  assert.equal(meter.summary().history.length,0);
});

test('projected flashlight updates immediately when the tunnel gate blocks the beam',()=>{
  const light=blackoutLighting(true);
  const player={id:'runner',floor:'B1',x:20,z:22.6};
  const world={gates:{'west-rail':{state:'open'}},opticsTopology:'open'};
  assert.equal(light.lightSurface(player,world,100,0,true),true);
  assert.ok(light.sampleReach(0)>3);
  assert.equal(light.lightSurface(player,world,110,0,true),false);
  world.gates['west-rail'].state='closed';
  world.opticsTopology='closed';
  assert.equal(light.lightSurface(player,world,120,0,true),true);
  assert.ok(light.sampleReach(0)<1.4);
});

test('architecture keeps resident chunks on both floors and attaches only conservatively visible chunks',()=>{
  const floors={L0:new Group(),B1:new Group()};
  const regions=buildRegions(floors);
  const near=regions.chunk('L0',25,23),far=regions.chunk('L0',55,52),below=regions.chunk('B1',25,23);
  const box=new BoxGeometry(1,1,1),material=new MeshBasicMaterial();
  for(const [region,x,z] of [[near,25,23],[far,55,52],[below,25,23]]){
    regions.piece(region,material,box,[x,1,z,1,2,1,0]);
  }
  regions.finish();
  const camera=new OrthographicCamera(-4,4,3,-3,.1,40);
  camera.position.set(25,8,33);camera.lookAt(25,1,23);camera.updateMatrixWorld(true);
  assert.deepEqual(regions.select('L0',camera,25,23,'high'),[near]);
  assert.equal(near.group.parent,floors.L0);
  assert.equal(far.group.parent,null);
  assert.deepEqual(regions.select('B1',camera,25,23,'high'),[below]);
  assert.equal(near.group.parent,null);
  assert.equal(below.group.parent,floors.B1);
  assert.equal(regions.floors.L0.size,2);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptiveResolution,graphicsOptions,renderClock } from '../client/graphics.js';
import { frameMeter } from '../client/diagnostics.js';

test('graphics settings migrate old profiles and reject invalid numeric overrides',()=>{
  assert.equal(graphicsOptions({preset:'standard'}).preset,'medium');
  assert.equal(graphicsOptions({preset:'performance'}).fps,0);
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

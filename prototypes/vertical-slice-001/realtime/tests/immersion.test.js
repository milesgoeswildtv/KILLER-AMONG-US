import assert from 'node:assert/strict';
import test from 'node:test';
import { CAMERA_COMPARISONS, CAMERA_ELEVATION, CAMERA_MAGNIFICATION, cameraBounds } from '../client/camera.js';
import { acousticProfile, scoreLevels, spatial, STEMS } from '../client/audio-design.js';
import { GENERATORS, point } from '../shared/world.js';

test('framing preserves 30 degrees and magnifies the existing projection at each supported aspect',()=>{
  assert.equal(CAMERA_ELEVATION,30);
  assert.equal(CAMERA_MAGNIFICATION,1.5);
  for(const aspect of [16/9,844/390,390/844]){
    const base=cameraBounds(aspect,1);
    for(const factor of CAMERA_COMPARISONS){
      const view=cameraBounds(aspect,factor);
      assert.ok(Math.abs(view.right*factor-base.right)<1e-9);
      assert.ok(Math.abs(view.top*factor-base.top)<1e-9);
      assert.equal(view.left,-view.right);
    }
  }
});

test('music distinguishes public power, advantages, and own health without using remote actor data',()=>{
  const me={health:'HEALTHY',floor:'L0'},low={phase:'active',me,deadline:1100,now:180};
  assert.equal(scoreLevels(low).length,STEMS.length);
  assert.deepEqual(scoreLevels(low),scoreLevels({...low,actors:[{role:'Killer',x:0,z:0}],traps:[{}]}));
  assert.notDeepEqual(scoreLevels(low),scoreLevels({...low,outcome:'survivor'}));
  assert.notDeepEqual(scoreLevels({...low,outcome:'survivor'}),scoreLevels({...low,outcome:'killer'}));
  assert.notDeepEqual(scoreLevels(low),scoreLevels({...low,me:{...me,health:'DOWN'}}));
  assert.notDeepEqual(scoreLevels(low),scoreLevels({...low,generators:{NW:{online:true},NE:{online:true}}}));
});

test('generator acoustics follow distance, walls, camera orientation, and floor membership',()=>{
  const source=GENERATORS.NW;
  const near=point(source.x-1,source.z);
  const outside=point(20,10);
  const world={generators:{},gates:{},rules:{repair:1}};
  const audible=spatial(near,source,0,world,15);
  const muffled=spatial(outside,source,0,world,15);
  assert.ok(audible.gain>muffled.gain);
  assert.equal(muffled.cutoff,760);
  assert.ok(audible.pan>0);
  assert.ok(spatial(near,source,Math.PI,world,15).pan<0);
  assert.equal(spatial({...near,floor:'B1'},source,0,world,15).gain,0);
  const control=point(33,13);
  assert.equal(acousticProfile(control,{circuits:{control:true},lighting:0}).energized,true);
  assert.equal(acousticProfile(control,{circuits:{control:true},lighting:3}).energized,false);
});

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { eligibleScenes, shuffleArchive } from '../client/after-dark/archive.js';
import { promotionalScenes, scenes } from '../client/after-dark/manifest.js';
import { roster } from '../shared/roster.js';

test('the archive uses approved art for every role and keeps one reel per Degen', () => {
  const canonical = new Set(roster.map(person => person.id));
  const individuals=scenes.filter(scene=>scene.category==='character');
  assert.equal(new Set(individuals.map(scene => scene.id)).size,26);
  assert.equal(new Set(individuals.map(scene => scene.src)).size,25);
  for (const scene of scenes) {
    for(const path of [scene.src,scene.poster].filter(Boolean)){
      assert.ok(existsSync(new URL('../../public/assets/' + path,import.meta.url)),path);
    }
    assert.ok((scene.characters ?? []).every(id=>canonical.has(id)));
    assert.ok(scene.duration>=4&&scene.duration<=15);
  }
  assert.deepEqual(new Set(individuals.flatMap(scene=>scene.characters)),canonical);
  assert.equal(promotionalScenes.length, 17);
  assert.equal(promotionalScenes.filter(scene=>scene.category==='cast').length, 13);
  assert.ok(promotionalScenes.every(scene=>scene.type==='video' && scene.poster));
});

test('weighted shuffle exposes every scene in a cycle and avoids consecutive repeats across bag boundaries', () => {
  const bag = shuffleArchive(scenes,()=>.18);
  let last;
  for(let cycle=0;cycle<7;cycle++){
    const seen=new Set();
    for(let i=0;i<scenes.length;i++){
      const scene=bag.next({opening:cycle===0&&i===0});
      if(cycle===0&&i===0)assert.equal(scene.category,'cinematic');
      assert.notEqual(scene.id,last);
      assert.ok(!seen.has(scene.id));
      seen.add(scene.id);
      last=scene.id;
    }
  }
});

test('low-quality mode excludes high-tier assets without a poster and respects disabled scenes', () => {
  const list=[
    {id:'full',src:'loop.webm',type:'video',tier:'high'},
    {id:'poster',src:'loop.mp4',poster:'still.avif',type:'video',tier:'high'},
    {id:'disabled',src:'still.png',type:'image',enabled:false},
    {id:'fallback',type:'procedural'},
  ];
  assert.deepEqual(eligibleScenes(list,'light').map(scene=>scene.id),['poster','fallback']);
  assert.deepEqual(eligibleScenes(list,'full').map(scene=>scene.id),['full','poster','fallback']);
});

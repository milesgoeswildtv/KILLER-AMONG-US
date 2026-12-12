import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { eligibleScenes, shuffleArchive } from '../client/after-dark/archive.js';
import { scenes } from '../client/after-dark/manifest.js';
import { suspects } from '../../../../public/characters.js';

test('the archive ships all thirty compositions without missing files or unofficial roster entries', () => {
  const canonical = new Set(suspects.map(person => person.id));
  assert.equal(new Set(scenes.map(scene => scene.id)).size,30);
  const targets = {character:12,cast:4,surveillance:4,blackout:4,detail:6};
  for (const [category,count] of Object.entries(targets)) {
    assert.equal(scenes.filter(scene=>scene.category===category).length,count);
  }
  for (const scene of scenes) {
    assert.ok(existsSync(new URL('../../public/assets/after-dark/' + scene.src,import.meta.url)),scene.src);
    assert.ok((scene.characters ?? []).every(id=>canonical.has(id)));
    assert.ok(scene.duration>=8&&scene.duration<=15);
  }
  assert.deepEqual(new Set(scenes.filter(scene=>scene.category==='character').flatMap(scene=>scene.characters)),canonical);
});

test('weighted shuffle exposes every scene in a cycle and avoids consecutive repeats across bag boundaries', () => {
  const bag = shuffleArchive(scenes,()=>.18);
  let last;
  for(let cycle=0;cycle<7;cycle++){
    const seen=new Set();
    for(let i=0;i<scenes.length;i++){
      const scene=bag.next({opening:cycle===0&&i===0});
      if(cycle===0&&i===0)assert.equal(scene.category,'character');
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

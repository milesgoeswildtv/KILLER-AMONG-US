import assert from 'node:assert/strict';
import test from 'node:test';
import { headquartersParts, matchesHeadquarters } from '../client/headquarters-scene.js';
import { fixedPartitionRuns } from '../client/circulation.js';
import { EXPANDED_MAP, LEGACY_MAP } from '../server/maps.js';

test('the new board loads the exact expanded plan and declines altered or legacy geometry', () => {
  assert.equal(matchesHeadquarters(EXPANDED_MAP), true);
  assert.equal(matchesHeadquarters(LEGACY_MAP), false);
  const altered = structuredClone(EXPANDED_MAP);
  altered.doors.vault.A[0][0]++;
  assert.equal(matchesHeadquarters(altered), false);
  const partition = structuredClone(EXPANDED_MAP);
  partition.walls.pop();
  assert.equal(matchesHeadquarters(partition), false);
});

test('authored rooms retain all nine anchors and rebuild only the fixed partition layer', () => {
  for (const lod of ['lod0','lod1']) {
    const parts = headquartersParts(EXPANDED_MAP,lod);
    assert.equal(parts.length,11);
    assert.deepEqual(parts.slice(0,2).map(part=>part.id), ['base-floor','below-grade-shell']);
    assert.ok(parts.slice(0,2).every(part => part.bake.endsWith(lod === 'lod1' ? '.webp' : '.png')));
    for (const [id,[x,z]] of Object.entries(EXPANDED_MAP.rooms)) {
      const part = parts.find(part => part.id === id);
      assert.deepEqual([part.x,part.z],[x-1,z-1]);
      assert.equal(part.model,`/tabletop/environment/${id}.glb`);
    }
  }
});

test('reconstructed industrial partitions use every fixed navigation edge exactly once', () => {
  const runs = fixedPartitionRuns(EXPANDED_MAP.walls);
  const reconstructed = runs.flatMap(({ eastWest,axis,start,end }) =>
    Array.from({ length: end - start }, (_, offset) => {
      const cell = start + offset + 1;
      return eastWest ? [cell,axis,cell,axis+1] : [axis,cell,axis+1,cell];
    }));
  const normalize = entries => entries.map(([x,z,u,v]) =>
    [`${x},${z}`,`${u},${v}`].sort().join(':')).sort();
  assert.deepEqual(normalize(reconstructed),normalize(EXPANDED_MAP.walls));
});

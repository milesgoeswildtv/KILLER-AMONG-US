import assert from 'node:assert/strict';
import test from 'node:test';
import { headquartersParts, matchesHeadquarters } from '../client/headquarters-scene.js';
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

test('both LOD profiles cover nine room anchors and all three board layers', () => {
  for (const lod of ['lod0', 'lod1']) {
    const parts = headquartersParts(EXPANDED_MAP, lod);
    assert.equal(parts.length, 12);
    assert.ok(parts.every(({ bake }) => bake.endsWith(lod === 'lod1' ? '.webp' : '.png')));
    assert.equal(new Set(parts.map(part => part.model)).size, 12);
    for (const [room, [col, row]] of Object.entries(EXPANDED_MAP.rooms)) {
      const part = parts.find(item => item.id === room);
      assert.deepEqual([part.x, part.z], [col - 1, row - 1]);
    }
    assert.equal(parts.find(part => part.id === 'office').model, '/tabletop/back-office/room.glb');
    if (lod === 'lod0') assert.equal(parts.find(part => part.id === 'vault').model, '/tabletop/vault/room.glb');
  }
});

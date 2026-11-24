import assert from 'node:assert/strict';
import test from 'node:test';
import { BoardCamera, cellCenter, projection } from '../public/board-camera.js';

function close(point, expected) {
  assert.ok(point.every((value, i) => Math.abs(value - expected[i]) < 1e-8),
    `Expected ${point.join(', ')} near ${expected.join(', ')}`);
}

test('floor projection and tap coordinates agree throughout each orientation', () => {
  for (let i = 0; i < 64; i++) {
    const camera = projection(i * Math.PI / 32, 17.4, [13.4, 19.2], 390, 372);
    for (const tile of ['1,1', '16,12', '26,22', '29,27']) {
      const world = cellCenter(tile);
      close(camera.ground(...camera.point(...world)), world);
    }
  }
});

test('quarter-turns interpolate about the same camera focus, including rapid turns', () => {
  const camera = new BoardCamera({ width: 29, height: 27 });
  camera.resize(390, 360);
  camera.center('16,11');
  const start = camera.angle;
  const scale = camera.transform.scale;
  camera.turn(1, 0, false);
  assert.equal(camera.step(150), true);
  assert.ok(Math.abs(camera.angle - start - Math.PI / 4) < 1e-8);
  camera.turn(1, 150, false);
  assert.equal(camera.step(450), false);
  assert.ok(Math.abs(camera.angle - start - Math.PI) < 1e-8);
  close(camera.transform.point(...cellCenter('16,11')), [195, 180]);
  assert.equal(camera.transform.scale, scale);
  camera.turn(-1, 500, true);
  assert.ok(Math.abs(camera.angle - start - Math.PI / 2) < 1e-8);
});

test('pan and pinch preserve the world position under the gesture', () => {
  const camera = new BoardCamera({ width: 29, height: 27 });
  camera.resize(390, 360);
  const world = camera.transform.ground(205, 151);
  camera.moveAnchor([205, 151], [260, 180], 1.6);
  close(camera.transform.point(...world), [260, 180]);
  camera.fit();
  assert.equal(camera.zoom, 1);
  close(camera.transform.point(14.5, 13.5), [195, 180]);
});

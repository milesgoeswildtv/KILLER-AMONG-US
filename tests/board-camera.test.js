import assert from 'node:assert/strict';
import test from 'node:test';
import { BoardCamera, cellCenter, projection } from '../public/board-camera.js';
import { EXPANDED_MAP, LEGACY_MAP } from '../server/maps.js';

function close(point, expected) {
  assert.ok(point.every((value, i) => Math.abs(value - expected[i]) < 1e-8),
    `Expected ${point.join(', ')} near ${expected.join(', ')}`);
}

test('gameplay stays at 30 degrees with a fixed local footprint across rotations', () => {
  for (const map of [EXPANDED_MAP, LEGACY_MAP]) {
    const camera = new BoardCamera(map);
    close([camera.elevation * 180 / Math.PI], [30]);
    close([camera.heading * 180 / Math.PI], [45]);
    for (const [width, height] of [[296, 294], [364, 362], [844, 638], [390, 844], [844, 390]]) {
      camera.resize(width, height);
      const anchor = cellCenter('16,14');
      camera.follow(anchor, 0, true);
      for (let i = 0; i < 64; i++) {
        camera.angle = i * Math.PI / 32;
        const view = camera.transform;
        close([view.scale], [Math.max(width / 12, height / 9.5)]);
        const top = view.ground(width / 2, 0);
        const bottom = view.ground(width / 2, height);
        assert.ok(Math.hypot(bottom[0] - top[0], bottom[1] - top[1]) <= 19.00001);
        close(view.point(...anchor), [width / 2, height / 2]);
        for (const vector of [[-4, 0], [-1, 2], [2, 1]]) {
          const world = anchor.map((value, index) => value + vector[index]);
          close(view.ground(...view.point(...world)), world);
        }
      }
    }
  }
});

test('corner tracking keeps the player inside the viewport and minimizes exterior space', () => {
  const camera = new BoardCamera(EXPANDED_MAP);
  camera.resize(364, 364);
  for (const anchor of [[0.5, 0.5], [34.5, 0.5], [0.5, 32.5], [34.5, 32.5]]) {
    camera.follow(anchor, 0, true);
    for (let i = 0; i < 64; i++) {
      camera.angle = i * Math.PI / 32;
      const view = camera.transform;
      const [x, y] = view.point(...anchor);
      assert.ok(Math.min(x, y, camera.width - x, camera.height - y) > 28);
      const centered = projection(camera.angle, view.scale, anchor, camera.width, camera.height);
      function interior(shot) {
        let count = 0;
        for (let py = 4; py < camera.height; py += 12) {
          for (let px = 4; px < camera.width; px += 12) {
            const [x, z] = shot.ground(px, py);
            if (x >= 0 && x <= EXPANDED_MAP.width && z >= 0 && z <= EXPANDED_MAP.height) count++;
          }
        }
        return count;
      }
      assert.ok(interior(view) > interior(centered));
    }
  }
});

test('follow eases between local pawn positions and rotation keeps scale constant', () => {
  const camera = new BoardCamera(EXPANDED_MAP);
  camera.resize(390, 388);
  camera.follow([15.5, 15.5], 0, true);
  const destination = [15.5, 16.5];
  assert.equal(camera.follow(destination, 54), true);
  assert.ok(camera.anchor[1] > 16 && camera.anchor[1] < 16.5);
  assert.equal(camera.follow(destination, 300), false);
  close(camera.transform.point(...destination), [195, 194]);

  const scale = camera.transform.scale;
  const heading = camera.heading;
  camera.turn(1, 300, false);
  assert.equal(camera.step(450), true);
  close([camera.angle], [heading + Math.PI / 4]);
  camera.turn(1, 450, false);
  for (let time = 450; time < 750; time += 5) {
    assert.equal(camera.step(time), true);
    assert.equal(camera.transform.scale, scale);
  }
  assert.equal(camera.step(750), false);
  close([camera.angle], [heading + Math.PI]);
  camera.turn(-1, 751, true);
  close([camera.angle], [heading + Math.PI / 2]);
});


test('full-screen portrait caps depth without changing zoom on rotation', () => {
  const camera = new BoardCamera(EXPANDED_MAP);
  camera.resize(390, 844);
  camera.follow(cellCenter('19,17'), 0, true);
  const scale = camera.transform.scale;
  close([camera.width / scale], [390 * 9.5 / 844]);
  for (let i = 0; i < 4; i++) {
    const view = camera.transform;
    assert.equal(view.scale, scale);
    const top = view.ground(195, 0);
    const bottom = view.ground(195, 844);
    close([Math.hypot(bottom[0] - top[0], bottom[1] - top[1])], [19]);
    close(view.ground(...view.point(...cellCenter('20,17'))), cellCenter('20,17'));
    camera.turn(1, i, true);
  }
});

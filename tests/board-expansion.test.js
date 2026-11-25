import assert from 'node:assert/strict';
import test from 'node:test';
import { cell, makeBoard } from '../server/board.js';
import { EXPANDED_MAP, LEGACY_MAP, mapForMatch } from '../server/maps.js';

const board = makeBoard(EXPANDED_MAP);

function distances(board, source, side, corridorOnly = false) {
  const visited = new Map([[source, 0]]);
  const queue = [source];
  for (const at of queue) for (const destination of board.neighbors(at, side, false)) {
    if (visited.has(destination) || (corridorOnly && board.roomAt(destination))) continue;
    visited.set(destination, visited.get(at) + 1);
    queue.push(destination);
  }
  return visited;
}

for (const side of ['A', 'B']) {
  test(`routing ${side} connects every walkable tile with at least seven normal corridor steps between rooms`, () => {
    const { width, height } = EXPANDED_MAP;
    assert.deepEqual([width, height], [35, 33]);
    const entrances = Object.entries(EXPANDED_MAP.doors).flatMap(([room, sides]) =>
      (sides.both ?? sides[side]).map(([x, y, tx, ty]) => ({ room, threshold: cell(x, y), floor: cell(tx, ty) })));
    for (const entry of entrances) {
      assert.ok(board.neighbors(entry.floor, side, false).includes(entry.threshold));
      const corridors = distances(board, entry.floor, side, true);
      const graph = distances(board, entry.floor, side);
      assert.equal(graph.size, (width - 2) * (height - 2));
      for (const target of entrances.filter(other => other.room !== entry.room)) {
        const label = `${entry.room} ${entry.floor} to ${target.room} ${target.floor}`;
        for (const path of [corridors, graph]) {
          assert.ok(path.has(target.floor), label + ' disconnected');
          assert.ok(path.get(target.floor) >= 7, label + ' too close');
        }
      }
    }
  });
}

test('secret passages are intentional shortcuts and cannot see into a different room', () => {
  const vault = '5,4';
  const back = '32,30';
  assert.ok(distances(board, vault, 'A').get(back) > 7);
  assert.deepEqual(board.routes(vault, 1, 'A', true)[back], [back]);
  assert.equal(board.routes(vault, 1, 'A', false)[back], undefined);
  assert.equal(board.awareness(vault, 'A', true).has(back), false);
  assert.equal(board.awareness(vault, 'A', false).has(back), false);
  assert.ok(board.awareness(back, 'A', true).has('34,29'));
});

test('the new map retains room footprints and keeps ongoing games pinned to their coordinates', () => {
  for (const [key, old] of Object.entries(LEGACY_MAP.rooms)) {
    assert.deepEqual(EXPANDED_MAP.rooms[key].slice(2), old.slice(2));
  }
  assert.equal(mapForMatch({ matchId: 'existing' }, EXPANDED_MAP), LEGACY_MAP);
  assert.equal(mapForMatch({ matchId: 'new', boardId: EXPANDED_MAP.id }, EXPANDED_MAP), EXPANDED_MAP);
  assert.equal(mapForMatch({ phase: 'lobby' }, EXPANDED_MAP), EXPANDED_MAP);
});

test('all lit tiles are real, separated floor chokepoints', () => {
  assert.equal(board.spotlight.WEST.size, 8);
  assert.equal(board.spotlight.EAST.size, 8);
  for (const wing of Object.values(EXPANDED_MAP.spotlights)) for (const choke of wing) {
    for (const [x, y] of choke) {
      const adjacent = board.neighbors(cell(x, y), 'A', false);
      assert.equal(board.roomAt(cell(x, y)), null);
      assert.deepEqual(new Set(adjacent), new Set([cell(x, y - 1), cell(x, y + 1)]));
    }
  }
});

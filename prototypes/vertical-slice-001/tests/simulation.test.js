import { test } from 'node:test';
import assert from 'node:assert/strict';
import { command, createState, lineClear, step, TARGETS, TUNING, worldAxes } from '../src/simulation.js';

function advance(state, seconds, input = { x:0, y:0 }, walls = [], emit) {
  for (let i = 0; i < Math.ceil(seconds/TUNING.step); i++) step(state,input,0,TUNING.step,walls,emit);
}
function at(id) {
  const state = createState();
  const target = TARGETS.find(item => item.id === id);
  state.x = target.useX; state.z = target.useZ;
  return state;
}
test('diagonal travel is normalized and rotation keeps forward aligned to the camera', () => {
  const forward = createState(), diagonal = createState();
  advance(forward, .7, {x:0, y:1});
  advance(diagonal, .7, {x:1, y:1});
  const start=createState(), travel=state=>Math.hypot(state.x-start.x,state.z-start.z);
  assert.ok(Math.abs(travel(forward)-travel(diagonal))<.002);
  const [x,z]=worldAxes(0,1,Math.PI/2);
  assert.ok(Math.abs(x+1)<.001 && Math.abs(z)<.001);
});
test('collision blocks the avatar and walls independently block gameplay visibility', () => {
  const state=createState();
  const wall={minX:-1.9,maxX:-1.2,minZ:-.6,maxZ:-.4};
  advance(state,1,{x:0,y:1},[wall]);
  assert.ok(state.z>wall.maxZ+TUNING.radius-.01);
  assert.equal(lineClear(state.x,state.z,state.x,-1,[wall],true),false);
});
test('repair can be interrupted by input, then completed on retry', () => {
  const state=at('generator');
  command(state,'interact',[]);
  advance(state,1);
  advance(state,.04,{x:0,y:-1});
  assert.equal(state.action,null);
  assert.equal(state.generator,false);
  command(state,'interact',[]);
  advance(state,TUNING.repair+.3);
  assert.equal(state.generator,true);
});
test('opening, looting, healing and burning have independent state transitions', () => {
  const state=at('crate');
  command(state,'interact',[]);
  advance(state,TUNING.search+.05);
  assert.equal(state.inventory[2],'Health Pack');
  state.health='injured';
  command(state,'slot2',[]);
  advance(state,1.6);
  assert.equal(state.health,'healthy');
  assert.equal(state.inventory[2],null);
  command(state,'ability',[]);
  advance(state,TUNING.ignition+.06);
  assert.equal(state.crate,'burning');
  advance(state,TUNING.burn+.06);
  assert.equal(state.crate,'burned');
  command(state,'ability',[]);
  assert.equal(state.action,null);
});
test('all switch states and a gate operated from either side', () => {
  const state=at('switch');
  for (const expected of [1,2,3,0]) {
    command(state,'interact',[]); advance(state,.67);
    assert.equal(state.lighting,expected);
  }
  const gate=at('gate');
  command(gate,'interact',[]);advance(gate,.75);
  assert.equal(gate.gate,true);
  gate.z=-6.11;
  command(gate,'interact',[]);advance(gate,.78);
  assert.equal(gate.gate,false);
});

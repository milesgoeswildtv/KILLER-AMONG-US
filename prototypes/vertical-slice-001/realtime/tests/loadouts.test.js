import assert from 'node:assert/strict';
import test from 'node:test';
import { createPerkRegistry, defaultProfile, perkSlots, productionPerks, standardLoadout } from '../shared/loadouts.js';
import { perkValue } from '../shared/perk-effects.js';
import { V6_RULES } from '../shared/config.js';
import { roster } from '../shared/roster.js';
import { addSeat, command, createRealtime, damage, input, lobbyCommand, paceFor, prepareHq, seat, tick } from '../server/match.js';
import { initializePerks } from '../server/perks.js';
import { editLoadout } from '../../../../server/degen-loadouts.js';

const selected = (survivor,killer) => ({survivor:{character:survivor,...standardLoadout()},killer:{character:killer,...standardLoadout()}});
const account = (subject,survivor,killer) => ({subject,name:subject,selection:selected(survivor,killer)});
const host = account('host','raven','queenpin');
const lock = s => prepareHq(s,()=>1);

test('all role loadouts have defaults and the 39 minor and 26 major positions are reserved without production entries',()=>{
  const profile=defaultProfile('test-player');
  assert.equal(roster.length,13);
  assert.equal(Object.keys(profile.loadouts).length,13);
  for(const modes of Object.values(profile.loadouts)){
    assert.deepEqual(modes.survivor,standardLoadout());
    assert.deepEqual(modes.killer,standardLoadout());
    assert.notEqual(modes.survivor,modes.killer);
  }
  assert.equal(perkSlots.filter(slot=>slot.tier==='minor').length,39);
  assert.equal(perkSlots.filter(slot=>slot.tier==='major').length,26);
  assert.equal(new Set(perkSlots.map(slot=>slot.id)).size,65);
  assert.equal(productionPerks.size,0);
  assert.throws(()=>editLoadout(profile,{action:'save',role:'killer',character:'raven',revision:0,
    loadout:{skin:'standard',minor:'raven:minor:1',major:null}}),/unavailable/);
  editLoadout(profile,{action:'equip',role:'killer',character:'prismite',revision:0});
  assert.equal(profile.equipped.killer,'prismite');
  assert.throws(()=>editLoadout(profile,{action:'equip',role:'killer',character:'raven',revision:0}),/changed/);
});

test('queued snapshots cannot be overwritten and keep side uniqueness even when a bot would be evicted',()=>{
  const s=createRealtime('TEST24',host,10,V6_RULES);
  lock(s);
  const p=seat(s,'host');
  assert.equal(p.character,'raven');
  const killer=account('guest','raven','raven');
  addSeat(s,killer);
  assert.equal(seat(s,'guest').character,'raven','different sides may use variants of one character');
  lobbyCommand(s,p,{act:'fillBots'},()=>0);
  const before=s.players.map(p=>p.id);
  assert.throws(()=>addSeat(s,account('collision','raven','firestarter')),/already in use/);
  assert.deepEqual(s.players.map(p=>p.id),before);
  addSeat(s,account('host','delinquent','delinquent'));
  assert.equal(p.character,'raven');
  assert.throws(()=>lobbyCommand(s,p,{act:'choose',character:'prismite'}),/locked/i);
  lobbyCommand(s,p,{act:'ready',ready:true});
  lobbyCommand(s,seat(s,'guest'),{act:'ready',ready:true});
  lobbyCommand(s,p,{act:'start'},()=>0);
  assert.equal(p.role,'Survivor');
  assert.equal(p.loadout.character,'raven');
  assert.equal(seat(s,'guest').role,'Killer');
  assert.equal(seat(s,'guest').loadout.character,'raven');
});

test('test-only passive and triggered modifiers change server movement and expire on the authoritative clock',()=>{
  const s=createRealtime('TEST24',host,10,V6_RULES);
  lock(s);
  const p=seat(s,'host');
  lobbyCommand(s,p,{act:'fillBots'},()=>0);
  lobbyCommand(s,p,{act:'ready',ready:true});
  lobbyCommand(s,p,{act:'start'},()=>0);
  tick(s,s.startAt);
  const baseline=paceFor(s,p,false);
  const fixture=createPerkRegistry([{
    id:'raven:minor:1',roles:['survivor'],name:'Test movement and impact',description:'Fixture',icon:'test',
    unlock:[],duration:1,cooldown:3,charges:1,stacking:'exclusive',
    balance:{pace:1.5},
    activation:{survivor:{event:'hit',when:{health:'HEALTHY'}}},
    effects:{survivor:{
      passive:[{channel:'damage',operation:'multiply',value:1}],
      triggered:[{channel:'movement',operation:'multiply',parameter:'pace'}],
    }},
  }]);
  p.loadout.minor='raven:minor:1';
  initializePerks(p,fixture);
  assert.equal(paceFor(s,p,false),baseline);
  assert.ok(damage(s,p,'Test hit'));
  assert.equal(p.hp,1);
  const modified=paceFor(s,p,false);
  assert.equal(modified,baseline*s.rules.injured*1.5);
  assert.equal(perkValue(s,p,'movement',1),1.5);
  const origin={x:p.x,z:p.z};
  const baselineMatch=structuredClone(s);
  const baselinePlayer=seat(baselineMatch,'host');
  initializePerks(baselinePlayer);
  const movement={seq:1,x:0,z:1,yaw:0,aim:null,sprint:false};
  input(s,p,movement);
  input(baselineMatch,baselinePlayer,movement);
  tick(s,s.now+s.rules.step);
  tick(baselineMatch,baselineMatch.now+baselineMatch.rules.step);
  const distance=person=>Math.hypot(person.x-origin.x,person.z-origin.z);
  assert.ok(distance(p)>distance(baselinePlayer),'live movement covers more distance under the fixture');
  tick(s,s.now+1);
  assert.equal(perkValue(s,p,'movement',1),1);
  assert.equal(paceFor(s,p,false),baseline*s.rules.injured);
  assert.throws(()=>command(s,p,{act:'perk',id:'raven:minor:1'}));
  initializePerks(p);
  assert.equal(p.perkRuntime,undefined);
});

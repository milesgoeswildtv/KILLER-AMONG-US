import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROSTER, addSeat, command, createRealtime, lobbyCommand, tick } from '../server/match.js';
import { view } from '../server/view.js';

const lobby=()=>createRealtime('BOTS',{subject:'host',name:'Verified player'},0);

test('the host can add and remove ready bots, and humans can take their seats and characters',()=>{
  const state=lobby(),host=state.players[0];
  command(state,host,{act:'fillBots'});
  assert.equal(view(state,host).seats.filter(seat=>seat.bot&&seat.ready&&seat.connected).length,5);
  command(state,host,{act:'choose',character:ROSTER[0].id});
  assert.equal(new Set(state.players.map(player=>player.character)).size,6);
  addSeat(state,{subject:'guest',name:'Verified guest'});
  const guest=state.players.find(player=>player.subject==='guest');
  assert.equal(state.players.filter(player=>player.bot).length,4);
  assert.throws(()=>command(state,guest,{act:'removeBots'}),/Only the host/);
  command(state,host,{act:'removeBots'});
  assert.deepEqual(state.players,[host,guest]);
});

test('five real-time bots repair the generators and extract with one idle human player',()=>{
  const state=lobby(),host=state.players[0];
  command(state,host,{act:'choose',character:ROSTER[0].id});
  command(state,host,{act:'fillBots'});
  command(state,host,{act:'ready',ready:true});
  // The fixed draw leaves the host as Killer and each bot as a Survivor.
  lobbyCommand(state,host,{act:'start'},()=>0);
  assert.equal(host.role,'Killer');
  const initial=state.players.map(({x,z})=>({x,z}));
  for(let step=1;step<=600/state.rules.step&&state.phase!=='finished';step++){
    host.seenAt=step*state.rules.step;
    tick(state,host.seenAt);
    if(step===250){
      const snapshot=view(state,host);
      assert.equal(snapshot.revealed,null);
      assert.ok(snapshot.roster.every(player=>!('role' in player)));
      assert.ok(state.players.slice(1).some((player,index)=>
        Math.hypot(player.x-initial[index+1].x,player.z-initial[index+1].z)>2));
    }
  }
  assert.ok(state.fullAt);
  assert.equal(state.exits.A.open,true);
  assert.equal(state.phase,'finished');
  assert.equal(state.players.filter(p=>p.bot&&p.health==='ESCAPED').length,5);
});

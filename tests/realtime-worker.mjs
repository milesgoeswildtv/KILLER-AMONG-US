import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

const base = process.env.KAU_BASE_URL ?? 'http://127.0.0.1:8787';
const realtime = '/realtime/api/';

function post(path, { cookie, token, data = {}, origin = base } = {}) {
  return fetch(base + path, {
    method: 'POST', body: JSON.stringify(data),
    headers: {
      origin, 'content-type': 'application/json',
      ...(cookie && { cookie }), ...(token && { authorization: 'Bearer ' + token }),
    },
  });
}

async function check(response, status) {
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}

async function signIn(cookie) {
  const response = await post('/api/auth/local', { cookie });
  assert.equal(response.status, 204);
  return response.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
}

async function profile(cookie) {
  return check(await fetch(base+realtime+'loadouts',{headers:{cookie}}),200);
}

async function equip(cookie,role,character,revision) {
  return check(await post(realtime+'loadouts',{cookie,data:{action:'equip',role,character,revision}}),200);
}

async function configure(cookie,survivor,killer) {
  const initial=await profile(cookie);
  const next=await equip(cookie,'survivor',survivor,initial.revision);
  return equip(cookie,'killer',killer,next.revision);
}

async function subscribe(cookie, token) {
  const url=new URL(realtime+'events',base);
  url.protocol=url.protocol==='https:'?'wss:':'ws:';
  const socket=new WebSocket(url,{
    protocols:['hq-v1',token],headers:{Origin:base,Cookie:cookie},
  });
  const messages=[];
  socket.addEventListener('message',event=>messages.push(event.data));
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Timed out opening HQ events')),5000);
    socket.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
    socket.addEventListener('error',()=>{clearTimeout(timer);reject(Error('HQ subscription refused'));},{once:true});
  });
  return {socket,messages};
}

test('the hosted High FPS path preserves the existing game and supports six authenticated seats', async t => {
  const legacy = await fetch(base + '/');
  assert.equal(legacy.status, 200);
  assert.equal((await fetch(base + '/api/health')).status, 200);
  const redirect = await fetch(base + '/realtime?code=ABCD23', { redirect: 'manual' });
  assert.equal(new URL(redirect.headers.get('location'), base).pathname, '/realtime/');
  assert.equal(new URL(redirect.headers.get('location'), base).search, '?code=ABCD23');
  const page = await fetch(base + '/realtime/');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.doesNotMatch(html, /Display name|id="name"/i);
  assert.match(html, /Sign in with CrashØut NetwØrk/);
  const script = html.match(/src="(\/realtime\/assets\/(?:game|index)-[^"]+\.js)"/)?.[1];
  assert.ok(script);
  assert.equal((await fetch(base + script)).status, 200);

  const { roster, auth } = await check(await fetch(base + realtime + 'roster'), 200);
  assert.equal(roster.length, 13);
  assert.doesNotMatch(html,/Choose character/);
  assert.equal(auth.player, null);
  await check(await post(realtime + 'create'), 401);
  const cookies = await Promise.all(Array.from({ length: 6 }, () => signIn()));
  await Promise.all(cookies.map((cookie,index)=>configure(cookie,roster[index].id,roster[index+6].id)));
  const initialProfile=await profile(cookies[0]);
  assert.equal(Object.keys(initialProfile.loadouts).length,13);
  const saved=await check(await post(realtime+'loadouts',{cookie:cookies[0],data:{action:'save',character:'prismite',
    role:'survivor',revision:initialProfile.revision,loadout:{skin:'standard',minor:null,major:null}}}),200);
  const refreshed=await signIn(cookies[0]);
  assert.deepEqual(await profile(refreshed),saved);
  await check(await post(realtime+'loadouts',{cookie:refreshed,data:{action:'save',character:'prismite',
    role:'survivor',revision:saved.revision,loadout:{skin:'unknown',minor:null,major:null}}}),400);
  await check(await post(realtime + 'create', { cookie: cookies[0], origin: 'https://example.com' }), 403);
  const host = await check(await post(realtime + 'create', { cookie: cookies[0], data: { name: 'Untrusted name' } }), 201);
  assert.match(host.state.seats[0].name, /^Desk /);
  const join = (cookie, code = host.state.code) => post(realtime + 'join', { cookie, data: { code } });
  const seats = [host, ...await Promise.all(cookies.slice(1).map(async cookie => check(await join(cookie), 201)))];
  const sync = (index, data, cookie = cookies[index]) =>
    post(realtime + 'sync', { cookie, token: seats[index].token, data });

  await check(await sync(0, {}, cookies[1]), 401);
  const outsider = await signIn();
  await check(await join(outsider), 409);
  const another = await check(await post(realtime + 'create', { cookie: outsider }), 201);
  assert.notEqual(another.state.code, host.state.code);
  assert.equal(another.state.seats.length, 1);
  await check(await post(realtime + 'leave', { cookie: outsider, token: another.token }), 200);
  await check(await join(outsider, another.state.code), 404);

  const lobbyCommand = (index, command) => sync(index, { matchId: host.state.matchId, command });
  const watchers=await Promise.all(seats.map((entry,i)=>subscribe(cookies[i],entry.token)));
  t.after(()=>watchers.forEach(({socket})=>socket.close()));
  await assert.rejects(subscribe(cookies[1],seats[0].token),/refused/);
  const states=await Promise.all(seats.map(async(_,i)=>(await check(await sync(i,{}),200)).state));
  const killer=states.findIndex(s=>s.lobbyRole==='Killer');
  const degens=states.map((_,i)=>i).filter(i=>i!==killer);
  const killerIdBefore=states[killer].meId;
  assert.equal(states.filter(s=>s.lobbyRole==='Killer').length,1);
  for(const [i,s] of states.entries()){
    assert.equal(s.lobbyEvents,true);
    assert.equal(s.occupied,6);
    assert.equal(s.seats.length,i===killer?6:5);
    if(i!==killer)assert.ok(!JSON.stringify(s).includes(killerIdBefore));
  }
  const ready=async(i,value)=>check(await lobbyCommand(i,{act:'ready',ready:value}),200);
  await ready(killer,true);
  assert.match((await check(await lobbyCommand(killer,{act:'choose',character:'prismite'}),200)).notice,/locked/i);
  await equip(cookies[0],'survivor','prismite',saved.revision);
  assert.equal((await profile(cookies[0])).equipped.survivor,'prismite');
  assert.equal((await check(await sync(0,{}),200)).state.seats.find(seat=>seat.id===states[0].meId).character,
    roster[states[0].lobbyRole==='Killer'?6:0].id,'account writes do not rewrite queued snapshots');
  for(const i of degens)await ready(i,true);
  const index=degens[0],otherTab=await subscribe(cookies[index],seats[index].token);
  otherTab.socket.close();
  await wait(100);
  assert.equal((await check(await sync(0,{}),200)).state.readyCount,6);
  watchers[index].socket.close();
  await wait(150);
  assert.equal((await check(await sync(0,{}),200)).state.readyCount,5);
  assert.match((await check(await lobbyCommand(0,{act:'start'}),200)).notice,/ready/i);
  watchers[index]=await subscribe(cookies[index],seats[index].token);
  await ready(index,true);
  await wait(200);
  const counts=watchers.map(w=>w.messages.length);
  assert.ok(watchers.every(w=>w.messages.length>0&&w.messages.every(m=>m==='refresh')));
  await wait(11000);
  assert.deepEqual(watchers.map(w=>w.messages.length),counts,'No idle socket traffic');
  const {state:loading}=await check(await lobbyCommand(0,{act:'start'}),200);
  assert.equal(loading.phase,'loading');
  assert.ok(loading.seats.every(s=>!('role' in s)&&!('subject' in s)));
  assert.equal((await check(await lobbyCommand(0,{act:'start'}),200)).state.matchId,loading.matchId);
  for(const i of degens){
    const s=(await check(await sync(i,{}),200)).state;
    assert.equal(s.phase,'loading');
    assert.ok(!JSON.stringify(s).includes(killerIdBefore));
  }
  await wait(3200);
  const initial = await Promise.all(seats.map(async (_, index) => (await check(await sync(index, {}), 200)).state));
  const killerId = initial.find(state => state.me.role === 'Killer').me.id;
  assert.equal(killerId,killerIdBefore);
  assert.ok(initial.every(state => state.phase === 'active' && state.revealed === killerId && state.killer.id === killerId));
  assert.equal(initial.filter(state => state.me.role === 'Killer').length, 1);
  for(const [index,state] of initial.entries()){
    assert.equal(state.me.character,roster[index+(state.me.role==='Killer'?6:0)].id);
    assert.deepEqual(state.me.loadout,{skin:'standard',minor:null,major:null});
  }
  assert.equal(new Set(initial.map(state => state.me.x + ',' + state.me.z)).size, 6);
  assert.ok(initial.every(state => state.roster.every(seat => !('role' in seat)) && !('submissions' in state)));

  const move = (index, seq) => sync(index, {
    matchId: loading.matchId, input: { seq, x: 0, z: 1, yaw: 0, aim: null, sprint: false },
  });
  for (let seq = 1; seq <= 5; seq++) {
    await Promise.all(seats.map(async (_, index) => check(await move(index, seq), 200)));
    await wait(85);
  }
  const moved = await Promise.all(seats.map(async (_, index) => (await check(await sync(index, {}), 200)).state));
  assert.ok(moved.some((state, index) => Math.hypot(state.me.x - initial[index].me.x, state.me.z - initial[index].me.z) > .1));
  assert.ok(moved.every((state, index) => state.me.hp === initial[index].me.hp && state.deadline === initial[index].deadline));

  const replacement = await signIn(cookies[1]);
  const rejoined = await check(await join(replacement), 201);
  assert.equal(rejoined.token, seats[1].token);
  assert.equal(rejoined.state.meId, initial[1].meId);
  assert.equal(rejoined.state.me.role, initial[1].me.role);
  assert.equal(rejoined.state.deadline, initial[1].deadline);
  await check(await post(realtime + 'leave', { cookie: replacement, token: rejoined.token }), 409);
});

test('a signed-in host can start a match with five playable bots', async () => {
  const cookie = await signIn();
  const { token, state: lobby } = await check(await post(realtime + 'create', { cookie }), 201);
  const sync = async (matchId, command) => check(await post(realtime + 'sync', { cookie, token, data: { matchId, command } }), 200);
  const { state: filled } = await sync(lobby.matchId, { act: 'fillBots' });
  const bots = filled.seats.filter(seat => seat.bot && seat.ready && seat.connected);
  assert.equal(filled.occupied,6);
  assert.equal(filled.readyCount,5);
  assert.equal(bots.length,lobby.lobbyRole==='Killer'?5:4);
  await sync(lobby.matchId, { act: 'ready', ready: true });
  const { state: loading } = await sync(lobby.matchId, { act: 'start' });
  assert.equal(loading.phase, 'loading');
  await wait(3200);
  const { state: active } = await sync(loading.matchId);
  assert.equal(active.phase, 'active');
  assert.equal(active.revealed, active.killer.id);
  assert.ok(active.roster.every(player => !('role' in player)));
});

test('leaving an open HQ transfers host without changing seats or roles',async()=>{
  const host=await signIn(),guest=await signIn();
  await Promise.all([configure(host,'queenpin','ghost'),configure(guest,'hellbunny','raven')]);
  const first=await check(await post(realtime+'create',{cookie:host}),201);
  const joined=await check(await post(realtime+'join',{cookie:guest,data:{code:first.state.code}}),201);
  await check(await post(realtime+'leave',{cookie:host,token:first.token}),200);
  const state=(await check(await post(realtime+'sync',{cookie:guest,token:joined.token}),200)).state;
  assert.equal(state.host,true);assert.equal(state.occupied,1);
  assert.equal(state.meId,joined.state.meId);assert.equal(state.lobbyRole,joined.state.lobbyRole);
  await check(await post(realtime+'leave',{cookie:guest,token:joined.token}),200);
});

test('an idle HQ promotes a connected guest when the host disconnects and the grace period expires',async t=>{
  const [host,guest]=await Promise.all([signIn(),signIn()]);
  await Promise.all([configure(host,'queenpin','ghost'),configure(guest,'hellbunny','raven')]);
  const first=await check(await post(realtime+'create',{cookie:host}),201);
  const joined=await check(await post(realtime+'join',{cookie:guest,data:{code:first.state.code}}),201);
  const hostWatch=await subscribe(host,first.token);
  const guestWatch=await subscribe(guest,joined.token);
  t.after(()=>{hostWatch.socket.close();guestWatch.socket.close();});
  await wait(250);
  const before=guestWatch.messages.length;
  hostWatch.socket.close();
  // One refresh on disconnect, another when the seat expires. During the
  // grace period the guest stays connected without making HTTP requests.
  await wait(1000);
  assert.ok(guestWatch.messages.length>before,'Disconnect reaches the guest');
  const afterDisconnect=guestWatch.messages.length;
  await wait(100500);
  assert.ok(guestWatch.messages.length>afterDisconnect,'Expiry wakes the idle guest');
  const {state}=await check(await post(realtime+'sync',{cookie:guest,token:joined.token}),200);
  assert.equal(state.host,true);assert.equal(state.occupied,1);
  assert.equal(state.meId,joined.state.meId);assert.equal(state.lobbyRole,joined.state.lobbyRole);
  await check(await post(realtime+'leave',{cookie:guest,token:joined.token}),200);
});

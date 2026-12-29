import { DurableObject } from 'cloudflare:workers';
import { GameError } from './lobby.js';
import { randomToken } from './network-oauth.js';
import { addSeat, command, createRealtime, migrateHqSelections, prepareHq, input, seat, tick, upgradeInventory } from '../prototypes/vertical-slice-001/realtime/server/match.js';
import { view } from '../prototypes/vertical-slice-001/realtime/server/view.js';
import { V6_RULES } from '../prototypes/vertical-slice-001/realtime/shared/config.js';
import { roster, rosterById } from '../prototypes/vertical-slice-001/realtime/shared/roster.js';

import { deliverProgressionEvent, outboxPrefix, progressionEndpoint, progressionEvents, retryMs } from './network-progression.js';

const clock = () => Date.now() / 1000;
const maxAge = 3600;
const response = (data, status = 200) => ({ data, status });
const rejected = (error, status) => response({ error }, status);

function expiry(state) {
  const anchor = state.phase === 'finished' ? state.endedAt : state.phase === 'lobby' ? state.createdAt : state.startedAt;
  return anchor + maxAge;
}

function checkpoint(state) {
  return JSON.stringify([state.phase, state.events?.findLast(event => event.type !== 'step')?.id, state.fullAt, state.contracted,
    state.tunnel?.state, state.afterOpen,
    state.players.map(p => [p.id, p.health, p.action?.kind, p.skillCheck?.id]),
    Object.values(state.gates ?? {}).map(g => g.state)]);
}

function upgradeLobby(state) {
  if(state.phase!=='lobby'||state.rules.kitVersion===6)return;
  state.rules=V6_RULES;
  const available=roster.filter(entry=>!state.players.some(player=>player.character===entry.id));
  for(const player of state.players){
    if(rosterById.has(player.character))continue;
    if(player.bot){
      const next=available.shift();
      Object.assign(player,{character:next.id,name:next.name});
    }else Object.assign(player,{character:null,ready:false});
  }
}

export class RealtimeRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
    this.syncWindows = new Map();
    ctx.blockConcurrencyWhile(async () => {
      this.record = await this.storage.get('room');
      if(this.record){
        const state=this.record.state;
        const inventoryChanged=upgradeInventory(state);
        const needsHq=['lobby','loading'].includes(state.phase)&&!state.lobbyEvents;
        if(needsHq){upgradeLobby(state);prepareHq(state);state.lobbyEvents=true;}
        const selectionsChanged=migrateHqSelections(state);
        if(inventoryChanged||needsHq||selectionsChanged)await this.storage.put('room',this.record);
      }
      this.savedAt = this.record?.state.now ?? 0;
    });
  }

  // Hibernation-compatible sockets carry no player data. Clients use the
  // authenticated HTTP route to read their own projection after an event.
  #notify() {
    for(const socket of this.ctx.getWebSockets()){
      if(socket.readyState===WebSocket.OPEN){
        try{socket.send('refresh');}catch{socket.close(1011,'Reconnect');}
      }
    }
  }

  #online(id,except) {
    return this.ctx.getWebSockets(id).some(socket=>socket!==except&&socket.readyState===WebSocket.OPEN);
  }

  async fetch(req) {
    const record=this.record,subject=req.headers.get('X-Seat-Subject');
    if(!record||!subject||record.grants.get(subject)!==req.headers.get('authorization')){
      return new Response(null,{status:403});
    }
    const state=record.state,now=clock();
    if(state.phase!=='lobby'||expiry(state)<=now)return new Response(null,{status:409});
    if(await this.#advance(state,record.grants,now))return new Response(null,{status:409});
    const player=seat(state,subject);
    if(!player)return new Response(null,{status:403});
    const pair=new WebSocketPair(),online=this.#online(player.id);
    this.ctx.acceptWebSocket(pair[1],[player.id]);
    pair[1].serializeAttachment({id:player.id});
    player.seenAt=now;
    player.socketOffline=false;
    await this.#save();
    await this.#schedule();
    if(online)pair[1].send('refresh');
    else this.#notify();
    return new Response(null,{status:101,webSocket:pair[0],headers:{'Sec-WebSocket-Protocol':'hq-v1'}});
  }

  webSocketMessage(ws){ws.close(1008,'Notifications only');}

  async webSocketClose(ws) {
    const id=ws.deserializeAttachment()?.id;
    ws.close();
    const state=this.record?.state;
    if(!id||state?.phase!=='lobby'||this.#online(id,ws))return;
    const player=state.players.find(p=>p.id===id);
    if(!player||player.socketOffline)return;
    player.seenAt=clock();
    player.socketOffline=true;
    player.ready=false;
    await this.#save();
    await this.#schedule();
    this.#notify();
  }

  webSocketError(ws){return this.webSocketClose(ws);}

  async #save() {
    const { state } = this.record;
    this.savedAt = state.now;
    if (state.phase !== 'finished' || this.record.progressionMatch === state.matchId) {
      await this.storage.put('room', this.record);
      return;
    }
    const record = { ...this.record, progressionMatch: state.matchId };
    const events = progressionEndpoint(this.env, 'blackout') ? progressionEvents(state) : [];
    // Persist the terminal checkpoint and its outbox in one storage transaction.
    await this.storage.transaction(async transaction => {
      await transaction.put('room', record);
      for (const event of events) await transaction.put(outboxPrefix + event.id, event);
      if (events.length) await transaction.setAlarm(Date.now() + 100);
    });
    if (this.record.state.matchId === state.matchId) this.record.progressionMatch = state.matchId;
  }

  async #schedule() {
    const pending = await this.storage.list({ prefix: outboxPrefix, limit: 1 });
    const deadlines=[];
    if(pending.size)deadlines.push(Date.now()+retryMs);
    if(this.record){
      const state=this.record.state;
      deadlines.push(expiry(state)*1000);
      if(state.phase==='lobby'){
        for(const p of state.players){
          if(!p.bot&&(p.socketOffline||!this.#online(p.id)))deadlines.push((p.seenAt+state.rules.reconnect)*1000+1);
        }
      }
    }
    if(deadlines.length)await this.storage.setAlarm(Math.ceil(Math.min(...deadlines)));
    else await this.storage.deleteAlarm();
  }

  async #remove() {
    for(const ws of this.ctx.getWebSockets())ws.close(1000,'Room closed');
    this.record = undefined;
    this.syncWindows.clear();
    await this.storage.delete('room');
    await this.#schedule();
  }

  async alarm() {
    const endpoint = progressionEndpoint(this.env, 'blackout');
    const entries = await this.storage.list({ prefix: outboxPrefix, limit: 32 });
    const remove = [];
    if (endpoint) {
      const results = await Promise.all([...entries].map(async ([id, event]) => [
        id, await deliverProgressionEvent(endpoint, this.env.NETWORK_PROGRESSION_ADAPTER_KEY, event),
      ]));
      for (const [id, result] of results) {
        if (result === 'retry') continue;
        if (result !== 'delivered') console.warn('NetwØrk progression delivery', result);
        remove.push(id);
      }
    } else {
      for (const [id, event] of entries) {
        if (Date.now() - Date.parse(event.occurred_at) >= 10 * 60_000) remove.push(id);
      }
    }
    if (remove.length) await this.storage.delete(remove);
    if (this.record && expiry(this.record.state) <= clock()) await this.#remove();
    else if(this.record?.state.phase==='lobby'){
      const {state,grants}=this.record;
      if(!await this.#advance(state,grants,clock()))await this.#schedule();
    }else await this.#schedule();
  }

  async create(code, identity) {
    const now = clock();
    if (this.record && expiry(this.record.state) > now) return null;
    this.syncWindows.clear();
    if(this.record)await this.#remove();
    const state = createRealtime(code, identity, now, V6_RULES);
    prepareHq(state);
    state.lobbyEvents=true;
    const player = seat(state, identity.subject);
    player.seenAt = now;
    const token = code + '.' + randomToken();
    this.record = { state, grants: new Map([[identity.subject, token]]) };
    await this.#save();
    await this.#schedule();
    return response({ token, state: view(state, player) }, 201);
  }

  async #advance(state, grants, now) {
    // Advance in fixed steps. Small intervals between requests must accumulate.
    const step = Math.round(state.rules.step * 1000);
    let ms = Math.round(state.now * 1000);
    const end = Math.round(now * 1000);
    while (ms + step <= end && ['loading', 'active'].includes(state.phase)) {
      ms += step;
      tick(state, ms / 1000);
    }
    if (state.phase === 'lobby' || state.phase === 'finished') state.now = now;
    if (state.phase !== 'lobby') return;
    const count=state.players.length;
    state.players = state.players.filter(player => {
      if(!player.bot&&!player.socketOffline&&this.#online(player.id))player.seenAt=now;
      if (player.bot || now - player.seenAt <= state.rules.reconnect) return true;
      grants.delete(player.subject);
      this.syncWindows.delete(player.subject);
      return false;
    });
    if (!seat(state, state.host)) state.host = state.players.find(player => !player.bot)?.subject;
    if(!state.host){await this.#remove();return true;}
    if(state.players.length!==count){await this.#save();this.#notify();}
  }

  #rateLimited(subject, now) {
    let use = this.syncWindows.get(subject);
    if (!use || now - use.start >= 1) {
      use = { start: now, count: 0 };
      this.syncWindows.set(subject, use);
    }
    return ++use.count > 35;
  }

  async request(identity, action, data, token) {
    if (!this.record) return rejected('Lobby code unavailable.', 404);
    const { state, grants } = this.record;
    const now = clock();
    if (expiry(state) <= now) {
      await this.#remove();
      return rejected('Lobby code unavailable.', 404);
    }
    if (action !== 'join' && (!token || grants.get(identity.subject) !== token)) {
      return rejected('This match session is unavailable.', 401);
    }
    if (grants.has(identity.subject) && this.#rateLimited(identity.subject, now)) {
      return rejected('Too many requests. Try again shortly.', 429);
    }
    const before = checkpoint(state);
    const phase = state.phase;
    if(await this.#advance(state,grants,now))return rejected('Lobby code unavailable.',404);
    if (phase !== 'finished' && state.phase === 'finished') await this.#save();
    upgradeLobby(state);

    if (action === 'join') {
      try {
        addSeat(state, identity);
      } catch (error) {
        if (!(error instanceof GameError)) throw error;
        return rejected(error.message, error.status);
      }
      const player = seat(state, identity.subject);
      const grant = grants.get(identity.subject) ?? state.code + '.' + randomToken();
      grants.set(identity.subject, grant);
      player.seenAt = now;
      await this.#save();
      if(state.phase==='lobby'){await this.#schedule();this.#notify();}
      return response({ token: grant, state: view(state, player) }, 201);
    }

    const player = seat(state, identity.subject);
    if (!player) return rejected('This match session is unavailable.', 401);
    if (action === 'leave') {
      if (!['lobby', 'finished'].includes(state.phase)) {
        return rejected('Your seat stays assigned until the match ends.', 409);
      }
      state.players = state.players.filter(other => other !== player);
      grants.delete(identity.subject);
      for(const ws of this.ctx.getWebSockets(player.id))ws.close(1000,'Seat left');
      this.syncWindows.delete(identity.subject);
      if (state.host === player.subject) state.host = state.players.find(other => !other.bot)?.subject;
      await (state.host ? this.#save() : this.#remove());
      if(state.host){await this.#schedule();this.#notify();}
      return response({ left: true });
    }

    if(!player.socketOffline||state.phase!=='lobby')player.seenAt=now;
    const current = data.matchId === state.matchId;
    if (current && data.input) input(state, player, data.input);
    let notice;
    let applied = false;
    if (current && data.command) {
      try {
        command(state, player, data.command);
        applied = true;
      } catch (error) {
        if (!(error instanceof GameError)) throw error;
        notice = error.message;
      }
    }
    if(state.phase==='lobby'&&!state.selectionsLocked)migrateHqSelections(state);
    if(state.phase==='lobby'&&!state.lobbyEvents){prepareHq(state);state.lobbyEvents=true;}
    if(applied||checkpoint(state)!==before||(state.phase!=='lobby'&&state.now-this.savedAt>=1))await this.#save();
    if(phase!==state.phase)await this.#schedule();
    if(applied&&(phase==='lobby'||state.phase==='lobby'))this.#notify();
    return response({ state: view(state, player), notice });
  }
}

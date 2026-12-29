import { loadoutAccount } from './server/degen-loadouts.js';
import { deliverProgressionEvent, lockdownProgressionEvents, progressionEndpoint, retryMs } from './server/network-progression.js';
import { DurableObject } from 'cloudflare:workers';
import { suspects } from './public/characters.js';
import { makeBoard } from './server/board.js';
import { advanceMatch, matchAlarmAt } from './server/bots.js';
import { gameConfig } from './server/config.js';
import { mapForMatch } from './server/maps.js';
import { authenticate, authStorage, isLocal, localLogin, logout } from './server/identity.js';
import { handleNetworkOAuth, json, oauthAvailable, tokenFormat } from './server/network-oauth.js';
import { applyAction, createMatch, GameError, joinMatch, viewMatch } from './server/match.js';
import { randomInt } from './server/random.js';
import { concurrentBoard } from './server/lockdown/concurrent/geometry.js';
import { concurrentConfig, apply as applyConcurrent, view as viewConcurrent } from './server/lockdown/concurrent/match.js';
import { advanceWithBots as advanceConcurrent, botMatchAlarmAt as concurrentAlarmAt } from './server/lockdown/concurrent/bots.js';
import { handlePieceSettings, piecePlayerId, pieceRegistry } from './server/pieces.js';
import { LOCKDOWN, LOCKDOWN_V2 } from './server/lockdown/config.js';
import { applyLockdownAction, viewLockdown } from './server/lockdown/match.js';
import { advanceLockdown, lockdownAlarmAt } from './server/lockdown/bots.js';
import { ROSTER } from './prototypes/vertical-slice-001/realtime/server/match.js';

export { GameIdentity } from './server/identity.js';
export { RealtimeRoom } from './server/realtime-worker.js';

// Preserve the deployed v1 namespace and its data during the cutover. The new
// HTTP API only binds GameRoom and does not open or modify legacy match records.
export class MatchLobby extends DurableObject {
  alarm() {}
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = () => Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
const lobbyCodeFormat = /^[A-HJ-NP-Z2-9]{6}$/;
const route = /^\/api\/lobbies\/([A-HJ-NP-Z2-9]{6})(?:\/(join|action))?$/i;

const deduction = { advance: advanceMatch, alarmAt: matchAlarmAt, apply: applyAction, view: viewMatch };
const lockdown = { advance: advanceLockdown, alarmAt: lockdownAlarmAt, apply: applyLockdownAction, view: viewLockdown };

const concurrent = { config: concurrentConfig, advance: advanceConcurrent, alarmAt: concurrentAlarmAt,
  apply: applyConcurrent, view: viewConcurrent };

function matchEngine(record, env) {
  if (record.mode === 'lockdown-v3') return concurrent;
  if (record.local && record.mode === 'lockdown-v2') return { ...lockdown, config: LOCKDOWN_V2 };
  if (record.local && record.mode === 'lockdown') return { ...lockdown, config: LOCKDOWN };
  return { ...deduction, config: gameConfig(record.local, env.HOSTED_PLAYTEST === 'true') };
}

function requireOrigin(req, url) {
  if (req.headers.get('origin') !== url.origin) throw new GameError('Use the game to submit this request.', 403);
}

async function commandBody(req) {
  if (!req.headers.get('content-type')?.startsWith('application/json') || !req.body) {
    throw new GameError('Invalid command.', 400);
  }
  const reader = req.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        throw new GameError('Command is too large.', 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof GameError) throw error;
    throw new GameError('Invalid command.', 400);
  } finally {
    reader.releaseLock();
  }
}

async function handleAPI(req, env, url) {
  const local = isLocal(url, env);
  const mode = local ?
    env.LOCKDOWN_V3_PLAYTEST === 'true' ? 'lockdown-v3' :
      env.LOCKDOWN_V2_PLAYTEST === 'true' ? 'lockdown-v2' : env.LOCKDOWN_PLAYTEST === 'true' ? 'lockdown' : 'deduction' :
    env.HOSTED_LOCKDOWN_V3 === 'true' ? 'lockdown-v3' : 'deduction';
  const { config } = matchEngine({ local, mode }, env);
  const prefix = local ? mode === 'deduction' ? 'local' : `local:${mode}` :
    mode === 'lockdown-v3' ? 'release:lockdown-v3' : 'release';
  const lobbyAt = (namespace, code) => env.MATCHES.getByName(`${namespace}:${code}`);
  if (req.method === 'POST') requireOrigin(req, url);
  if (url.pathname === '/api/health' && req.method === 'GET') {
    return json({ ok: true, approvedRules: Boolean(config?.approved), hostedPlaytest: !local && Boolean(config && !config.approved) });
  }
  if (url.pathname === '/api/auth/session' && req.method === 'GET') {
    const player = await authenticate(req, env);
    return json({
      player: player ? { name: player.name } : null, local, playable: Boolean(config), provisional: Boolean(config && !config.approved),
      networkAvailable: oauthAvailable(env, url.origin),
      ...(mode !== 'deduction' && { mode: 'lockdown', rulesVersion: config.revision ?? 1 }),
      ...(local && ['lockdown-v2', 'lockdown-v3'].includes(mode) && env.FX_LAB === 'true' && { presentationPreview: true }),
    });
  }
  if (url.pathname === '/api/auth/local' && req.method === 'POST') return localLogin(req, env);
  if (url.pathname === '/api/auth/logout' && req.method === 'POST') return logout(req, env);
  if (url.pathname.startsWith('/api/auth/network/')) {
    return await handleNetworkOAuth(req, env, authStorage(env)) ?? json({ error: 'Unknown route.' }, 404);
  }

  if (url.pathname === '/api/settings' || url.pathname.startsWith('/api/settings/')) {
    const identity = await authenticate(req, env);
    if (!identity) return json({ error: 'Sign in to open Settings.' }, 401);
    return handlePieceSettings(req, env, identity, local, url.pathname, commandBody);
  }

  const match = url.pathname.match(route);
  const create = url.pathname === '/api/lobbies' && req.method === 'POST';
  if (!match && !create) return json({ error: 'Unknown route.' }, 404);
  const identity = await authenticate(req, env);
  if (!identity) return json({ error: 'Sign in to access the game.' }, 401);
  if (!config) return json({ error: 'The release match configuration is awaiting approval.' }, 503);
  if (create) {
    for (let attempts = 0; attempts < 4; attempts++) {
      const candidate = code();
      if (!local) {
        const other = prefix === 'release' ? 'release:lockdown-v3' : 'release';
        if (await lobbyAt(other, candidate).exists()) continue;
      }
      const lobby = lobbyAt(prefix, candidate);
      const created = await lobby.create(candidate, identity, local, mode);
      if (created) return json(created, 201);
    }
    return json({ error: 'Could not reserve a lobby code. Try again.' }, 503);
  }
  const lobbyCode = match[1].toUpperCase();
  const action = match[2] ?? 'state';
  if (req.method !== (action === 'state' ? 'GET' : 'POST')) return json({ error: 'Method not allowed.' }, 405);
  const command = action === 'action' ? await commandBody(req) : null;
  const result = await lobbyAt(prefix, lobbyCode).request(identity, action, command);
  // Persisted lobbies are readable on either side of a hosted cutover.
  if (!local && result.status === 404) {
    const previous = prefix === 'release' ? 'release:lockdown-v3' : 'release';
    const existing = await lobbyAt(previous, lobbyCode).request(identity, action, command);
    return json(existing.data, existing.status);
  }
  return json(result.data, result.status);
}

async function handleRealtime(req, env, url) {
  const action = url.pathname.slice('/realtime/api/'.length);
  if (!['roster', 'create', 'join', 'sync', 'leave', 'events', 'loadouts'].includes(action)) {
    return json({ error: 'Unknown route.' }, 404);
  }
  const methods = action === 'loadouts' ? ['GET', 'POST'] : [['roster', 'events'].includes(action) ? 'GET' : 'POST'];
  if (!methods.includes(req.method)) {
    return json({ error: 'Method not allowed.' }, 405);
  }
  if (req.method === 'POST' || action === 'events') requireOrigin(req, url);
  const local = isLocal(url, env);
  const identity = await authenticate(req, env);
  if (action === 'roster') {
    return json({
      roster: ROSTER.map(({ id, name, title, tint }) => ({ id, name, title, tint })),
      auth: { player: identity ? { name: identity.name } : null, local, networkAvailable: oauthAvailable(env, url.origin) },
    });
  }
  if (!identity) return json({ error: 'Sign in to access the game.' }, 401);
  const account = loadoutAccount(env, identity, local);
  if (action === 'loadouts' && req.method === 'GET') return json(await account.getDegenProfile(identity.subject));
  const room = candidate => env.REALTIME_MATCHES.getByName(`${local ? 'local' : 'release'}:${candidate}`);
  if (action === 'events') {
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json({error:'WebSocket required.'},426);
    const [protocol, grant] = (req.headers.get('sec-websocket-protocol') ?? '').split(',').map(s=>s.trim());
    const [candidate, secret, extra] = (grant ?? '').split('.');
    if (protocol !== 'hq-v1' || extra!==undefined || !lobbyCodeFormat.test(candidate) || !tokenFormat.test(secret??'')) {
      return json({error:'Invalid seat.'},401);
    }
    return room(candidate).fetch(new Request('https://room/events',{headers:{
      Upgrade:'websocket','X-Seat-Subject':identity.subject,Authorization:grant,
    }}));
  }
  const data = await commandBody(req);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new GameError('Invalid command.', 400);
  if (action === 'loadouts') {
    const result = await account.editDegenProfile(identity.subject, data);
    return result.profile ? json(result.profile) : json({ error: result.error }, result.status);
  }
  if (action === 'create' || action === 'join') {
    identity.selection = await account.getQueueSelection(identity.subject);
    if (action === 'create' && !identity.selection) throw new GameError('Save valid equipped loadouts in the Degen List before matchmaking.', 409);
  }
  if (action === 'create') {
    for (let attempt = 0; attempt < 4; attempt++) {
      const candidate = code();
      const result = await room(candidate).create(candidate, identity);
      if (result) return json(result.data, result.status);
    }
    return json({ error: 'Could not reserve a lobby code. Try again.' }, 503);
  }
  if (action === 'join') {
    const candidate = typeof data.code === 'string' ? data.code.trim().toUpperCase() : '';
    if (!lobbyCodeFormat.test(candidate)) return json({ error: 'Enter a valid lobby code.' }, 400);
    const result = await room(candidate).request(identity, action, data, null);
    return json(result.data, result.status);
  }
  const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
  const [candidate, grant, extra] = (token ?? '').split('.');
  if (extra !== undefined || !lobbyCodeFormat.test(candidate) || !tokenFormat.test(grant ?? '')) {
    return json({ error: 'This match session is unavailable.' }, 401);
  }
  const result = await room(candidate).request(identity, action, data, token);
  return json(result.data, result.status);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (['/fx-lab', '/fx-lab/', '/fx-lab.html'].includes(url.pathname)) {
      if (env.FX_LAB !== 'true') return new Response('Not found', { status: 404 });
      if (url.pathname !== '/fx-lab') return Response.redirect(new URL('/fx-lab', url), 302);
      return env.ASSETS.fetch(req);
    }
    if (url.pathname === '/realtime') return Response.redirect(new URL('/realtime/' + url.search, url), 308);
    const realtime = url.pathname.startsWith('/realtime/api/');
    if (!realtime && !url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      return await (realtime ? handleRealtime(req, env, url) : handleAPI(req, env, url));
    } catch (error) {
      if (error instanceof GameError) return json({ error: error.message }, error.status);
      console.error('Game API operation failed');
      return json({ error: 'The game service is temporarily unavailable.' }, 503);
    }
  },
};

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
    this.boards = new Map();
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY, data TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS progression_presence (subject TEXT PRIMARY KEY, match_id TEXT NOT NULL, last_seen INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS progression_outbox (id TEXT PRIMARY KEY, data TEXT NOT NULL)');
  }

  read() {
    const row = this.sql.exec('SELECT data FROM room WHERE id = 1').toArray()[0];
    return row ? JSON.parse(row.data) : null;
  }

  async schedule(record, engine, retryAt = Date.now() + retryMs) {
    const deadline = engine.alarmAt(record.state, engine.config);
    const pending = this.sql.exec('SELECT 1 FROM progression_outbox LIMIT 1').toArray().length;
    const next = Math.min(deadline ?? Infinity, pending ? retryAt : Infinity);
    if (Number.isFinite(next)) await this.storage.setAlarm(next);
    else await this.storage.deleteAlarm();
  }

  async save(record, previousAlarm, engine) {
    let queued = 0;
    this.storage.transactionSync(() => {
      const { state } = record;
      if (!record.local && record.mode === 'lockdown-v3' && state.phase === 'finished' &&
          record.progressionMatch !== state.matchId && progressionEndpoint(this.env, 'lockdown-v3')) {
        const seen = new Map(this.sql.exec('SELECT subject,last_seen FROM progression_presence WHERE match_id=?', state.matchId)
          .toArray().map(row => [row.subject, row.last_seen]));
        const events = lockdownProgressionEvents(state, seen);
        for (const entry of events) this.sql.exec('INSERT OR IGNORE INTO progression_outbox VALUES (?,?)', entry.id, JSON.stringify(entry));
        queued = events.length;
        record.progressionMatch = state.matchId;
      }
      if (state.matchId) this.sql.exec('DELETE FROM progression_presence WHERE match_id<>?', state.matchId);
      this.sql.exec('INSERT OR REPLACE INTO room VALUES (1, ?)', JSON.stringify(record));
    });
    // Preserve gameplay deadlines when an outbox also needs an alarm.
    if (queued || this.sql.exec('SELECT 1 FROM progression_outbox LIMIT 1').toArray().length) {
      await this.schedule(record, engine, Date.now() + (queued ? 100 : retryMs));
    } else {
      const deadline = engine.alarmAt(record.state, engine.config);
      if (deadline && deadline !== previousAlarm) await this.storage.setAlarm(deadline);
      else if (!deadline && previousAlarm) await this.storage.deleteAlarm();
    }
  }

  async flushProgression() {
    const endpoint = progressionEndpoint(this.env, 'lockdown-v3');
    const entries = this.sql.exec('SELECT id,data FROM progression_outbox LIMIT 32').toArray();
    const results = await Promise.all(entries.map(async row => {
      const entry = JSON.parse(row.data);
      if (Date.now() - Date.parse(entry.occurred_at) >= 10 * 60_000) return [row.id, 'expired'];
      if (!endpoint) return [row.id, 'retry'];
      return [row.id, await deliverProgressionEvent(endpoint, this.env.NETWORK_PROGRESSION_ADAPTER_KEY, entry)];
    }));
    for (const [id, outcome] of results) {
      if (outcome === 'retry') continue;
      if (outcome !== 'delivered') console.warn('NetwØrk progression delivery', outcome);
      this.sql.exec('DELETE FROM progression_outbox WHERE id=?', id);
    }
  }

  boardFor(state, config) {
    if (config.revision === 3) return concurrentBoard;
    const map = mapForMatch(state, config.map);
    if (!this.boards.has(map.id)) this.boards.set(map.id, makeBoard(map));
    return this.boards.get(map.id);
  }

  exists() {
    return Boolean(this.read());
  }

  async create(lobbyCode, identity, local, mode) {
    if (this.read()) return null;
    const state = createMatch(lobbyCode, identity);
    const record = { local, state, ...(mode !== 'deduction' && { mode }) };
    const engine = matchEngine(record, this.env);
    await this.save(record, undefined, engine);
    return engine.view(state, identity, engine.config, this.boardFor(state, engine.config));
  }

  async request(identity, action, command) {
    let record = this.read();
    if (!record) return { data: { error: 'Lobby code not found.' }, status: 404 };
    const { local } = record;
    let equipped;
    if (action === 'action' && command?.action === 'start' &&
        record.state.phase === 'lobby' && record.state.host === identity.subject) {
      const subjects = record.state.players.filter(p => !p.bot).map(p => p.subject);
      const ids = await Promise.all(subjects.map(piecePlayerId));
      const grants = await pieceRegistry(this.env, local).equippedPieces(ids);
      equipped = Object.fromEntries(grants.map(grant => [
        subjects[ids.indexOf(grant.player)], suspects.find(s => s.id === grant.piece)?.name,
      ]));
      const fresh = this.read();
      if (JSON.stringify(fresh.state.players.map(p => p.id)) !== JSON.stringify(record.state.players.map(p => p.id))) {
        return { data: { error: 'The lobby changed. Start the match again.' }, status: 409 };
      }
      record = fresh;
    }
    const { state } = record;
    const engine = matchEngine(record, this.env);
    const { config } = engine;
    if (!config) return { data: { error: 'Match configuration unavailable.' }, status: 503 };
    const board = this.boardFor(state, config);
    const now = Date.now();
    const previousAlarm = engine.alarmAt(state, config);
    if (!local && record.mode === 'lockdown-v3' && state.phase === 'playing' &&
        state.players.some(player => !player.bot && player.subject === identity.subject) &&
        progressionEndpoint(this.env, 'lockdown-v3')) {
      this.sql.exec(`INSERT INTO progression_presence VALUES (?,?,?) ON CONFLICT(subject) DO UPDATE
        SET match_id=excluded.match_id,last_seen=excluded.last_seen
        WHERE excluded.match_id<>progression_presence.match_id OR excluded.last_seen>progression_presence.last_seen+1000`,
      identity.subject, state.matchId, now);
    }
    let changed = engine.advance(state, config, board, now);
    try {
      if (action === 'join') changed = joinMatch(state, identity, config.seats) || changed;
      if (action === 'action') {
        if (config.revision === 3) {
          // A rejected command must preserve clock work without persisting any
          // partial interaction. No awaits between read, validation and commit.
          const staged = structuredClone(state);
          engine.apply(staged, identity.subject, command, config, board, now, { equipped });
          record.state = staged;
        } else engine.apply(state, identity.subject, command, config, board, now, { equipped });
        changed = true;
      }
      const left = action === 'action' && command.action === 'leave';
      const data = left ? { left: true } : engine.view(record.state, identity, config, board, now);
      // Timestamp each projection, including polls with no changes. This
      // orders snapshots without exposing when any other seat performed an action.
      if (!left && local && record.mode === 'lockdown-v2' && this.env.FX_LAB === 'true') data.fxObservedAt = now;
      if (changed) await this.save(record, previousAlarm, engine);
      return { data, status: 200 };
    } catch (error) {
      if (!(error instanceof GameError)) throw error;
      if (changed) await this.save(record, previousAlarm, engine);
      return { data: { error: error.message }, status: error.status };
    }
  }

  async alarm() {
    const record = this.read();
    if (!record) return;
    const engine = matchEngine(record, this.env);
    const { config } = engine;
    if (!config) return;
    const board = this.boardFor(record.state, config);
    const previousAlarm = engine.alarmAt(record.state, config);
    if (engine.advance(record.state, config, board, Date.now())) await this.save(record, previousAlarm, engine);
    else if (previousAlarm) await this.storage.setAlarm(previousAlarm);
    if (this.sql.exec('SELECT 1 FROM progression_outbox LIMIT 1').toArray().length) {
      // Schedule recovery before awaiting the NetwØrk call.
      await this.schedule(record, engine);
      await this.flushProgression();
      const latest = this.read();
      if (latest) await this.schedule(latest, matchEngine(latest, this.env));
    }
  }
}

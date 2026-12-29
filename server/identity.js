import { DurableObject } from 'cloudflare:workers';
import { profileView, queueSelection, readProfile, recordPerkProgress, updateProfile } from './degen-loadouts.js';
import { GameError } from './lobby.js';
import { PieceRegistry } from './pieces.js';
import {
  json, oauthAvailable, randomToken, readCookie, refreshNetworkSession, secureCookie, tokenFormat,
} from './network-oauth.js';

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE = '__Host-kau-session';
const LOCAL_COOKIE = 'kau-local-session';
const LOCAL_ID = 'kau-local-identity';

export function isLocal(url, env) {
  return env.LOCAL_PLAY === 'true' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

function store(env, token) {
  return env.IDENTITY.getByName(token);
}

export function authStorage(env) {
  return {
    createFlow: (handle, flow, seconds) => store(env, handle).createFlow(flow, seconds),
    takeFlow: (handle, state) => store(env, handle).takeFlow(state),
    async openSession(session) {
      const handle = randomToken();
      await store(env, handle).openSession(session);
      return secureCookie(SESSION_COOKIE, handle, SESSION_MS / 1000);
    },
  };
}

function sessionHandle(req, local) {
  const handle = readCookie(req, local ? LOCAL_COOKIE : SESSION_COOKIE);
  return tokenFormat.test(handle) ? handle : null;
}

export async function authenticate(req, env) {
  const url = new URL(req.url);
  const local = isLocal(url, env);
  if (!local && !oauthAvailable(env, url.origin)) return null;
  const handle = sessionHandle(req, local);
  return handle ? store(env, handle).getIdentity() : null;
}

export async function localLogin(req, env) {
  if (!isLocal(new URL(req.url), env)) return json({ error: 'Route unavailable.' }, 404);
  let seed = readCookie(req, LOCAL_ID);
  if (!tokenFormat.test(seed)) seed = randomToken();
  const alias = seed.slice(0, 4).toUpperCase();
  const handle = randomToken();
  await store(env, handle).openSession({
    identity: { subject: `local:${seed}`, name: `Desk ${alias}` }, expires: Date.now() + SESSION_MS,
  });
  const headers = new Headers({ 'cache-control': 'no-store' });
  headers.append('set-cookie', secureCookie(LOCAL_ID, seed, 90 * 24 * 60 * 60, false));
  headers.append('set-cookie', secureCookie(LOCAL_COOKIE, handle, SESSION_MS / 1000, false));
  return new Response(null, { status: 204, headers });
}

export async function logout(req, env) {
  const local = isLocal(new URL(req.url), env);
  const handle = sessionHandle(req, local);
  if (handle) await store(env, handle).clear();
  return new Response(null, {
    status: 204,
    headers: {
      'cache-control': 'no-store',
      'set-cookie': secureCookie(local ? LOCAL_COOKIE : SESSION_COOKIE, '', 0, !local),
    },
  });
}

export class GameIdentity extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS auth (id INTEGER PRIMARY KEY, data TEXT NOT NULL)');
  }

  read() {
    const row = this.sql.exec('SELECT data FROM auth WHERE id = 1').toArray()[0];
    return row ? JSON.parse(row.data) : null;
  }

  write(data) {
    this.sql.exec('INSERT OR REPLACE INTO auth VALUES (1, ?)', JSON.stringify(data));
  }

  async createFlow(flow, seconds) {
    const until = Date.now() + seconds * 1000;
    this.write({ flow, until });
    await this.storage.setAlarm(until);
  }

  takeFlow(state) {
    const data = this.read();
    if (!data?.flow || data.until <= Date.now() || data.flow.state !== state) return null;
    this.sql.exec('DELETE FROM auth');
    return data.flow;
  }

  async openSession(session) {
    const until = Date.now() + SESSION_MS;
    this.write({ session, until });
    await this.storage.setAlarm(until);
  }

  getIdentity() {
    const data = this.read();
    const now = Date.now();
    if (!data?.session || data.until <= now) return null;
    if (data.session.expires > now) return data.session.identity;
    if (!data.session.refreshToken) return null;
    this.refreshing ??= this.refresh(data, now).finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  async refresh(data, now) {
    try {
      const session = await refreshNetworkSession(this.env, data.session, now);
      if (!this.read() || data.until <= Date.now()) return null;
      this.write({ session, until: data.until });
      return session.identity;
    } catch (error) {
      if (error.permanent) this.clear();
      return null;
    }
  }

  #initLoadouts() {
    this.sql.exec('CREATE TABLE IF NOT EXISTS degen_profile (id INTEGER PRIMARY KEY, data TEXT NOT NULL)');
  }

  getDegenProfile(subject) {
    this.#initLoadouts();
    return profileView(readProfile(this.storage, subject));
  }

  editDegenProfile(subject, data) {
    this.#initLoadouts();
    try {
      return { profile: profileView(updateProfile(this.storage, subject, data)) };
    } catch (error) {
      if (!(error instanceof GameError)) throw error;
      return { error: error.message, status: error.status };
    }
  }

  getQueueSelection(subject) {
    this.#initLoadouts();
    return queueSelection(this.storage, subject);
  }

  recordDegenProgress(subject, eventId, increments) {
    this.#initLoadouts();
    return profileView(recordPerkProgress(this.storage, subject, eventId, increments));
  }

  get locker() { return this.pieceLocker ??= new PieceRegistry(this.storage); }

  getPiece(player) { return this.locker.get(player); }
  equippedPieces(players) { return this.locker.equipped(players); }
  issuePiece(player, piece) { return this.locker.issue(player, piece); }
  redeemPiece(player, code) { return this.locker.redeem(player, code); }
  equipPiece(player, equipped) { return this.locker.equip(player, equipped); }

  clear() {
    this.sql.exec('DELETE FROM auth');
  }

  alarm() {
    this.clear();
  }
}

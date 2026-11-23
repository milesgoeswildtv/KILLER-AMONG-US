import assert from 'node:assert/strict';
import test from 'node:test';
import { SignJWT } from 'jose';
import worker, { MatchLobby } from '../worker.js';
import { networkSubject, simulateProvider } from './network-provider.js';

const origin = 'https://killer.example.test';
const env = {
  CRASHOUT_OIDC_CLIENT_ID: 'killer-test-client',
  CRASHOUT_OIDC_CLIENT_SECRET: 'fixture-client-secret',
  CRASHOUT_OIDC_REDIRECT_URI: origin + '/api/auth/network/callback',
  NETWORK_SESSION_SECRET: 'fixture-network-session-secret-32-bytes',
};
const send = (path, options, configured = env) => worker.fetch(new Request(origin + path, options), configured);

test('Network is the only account entry and lobby creation rejects unauthenticated users', async () => {
  for (const api of ['discord', 'telegram', 'register', 'login']) {
    assert.equal((await send('/api/auth/' + api)).status, 404);
  }
  assert.equal((await send('/api/lobby/create', { method: 'POST', headers: { 'x-network-subject': 'forged' } })).status, 401);
  assert.equal((await send('/api/lobby/ABC123/state')).status, 401);
  assert.equal((await send('/game.html')).headers.get('location'), '/lobby.html');
});

test('Worker requires exact site callback and binds the OAuth transaction to the browser', async () => {
  const start = await send('/api/auth/network/start?next=https://other.example');
  assert.equal(start.status, 302);
  const authorization = new URL(start.headers.get('location'));
  assert.equal(authorization.searchParams.get('client_id'), env.CRASHOUT_OIDC_CLIENT_ID);
  assert.equal(authorization.searchParams.get('redirect_uri'), env.CRASHOUT_OIDC_REDIRECT_URI);
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(authorization.searchParams.get('nonce'));
  const cookie = start.headers.get('set-cookie');
  assert.match(cookie, /^__Host-crashout-flow=/);
  assert.match(cookie, /HttpOnly; Secure; SameSite=Lax/);
  assert.equal(JSON.parse(decodeURIComponent(cookie.split(';')[0].split('=')[1])).next, '/lobby.html');
  const callback = await send('/api/auth/network/callback?state=bogus&code=bogus', { headers: { cookie: cookie.split(';')[0] } });
  assert.equal(callback.headers.get('location'), '/lobby.html?network=expired');
  assert.equal((await send('/api/auth/network/start', undefined, { ...env, CRASHOUT_OIDC_REDIRECT_URI: 'https://wrong.example' })).status, 503);
});

test('signed provider callback opens a session and returns to the requested game screen', async (t) => {
  const start = await send('/api/auth/network/start?next=/game.html');
  const authorize = new URL(start.headers.get('location'));
  const callback = await simulateProvider(t, authorize, start.headers.get('set-cookie').split(';')[0]);
  const expired = await worker.fetch(callback('bad-nonce'), env);
  assert.equal(expired.headers.get('location'), '/lobby.html?network=failed');
  const complete = await worker.fetch(callback('valid'), env);
  assert.equal(complete.headers.get('location'), '/game.html');
  const cookie = complete.headers.getSetCookie().find((value) => value.startsWith('__Host-kau-session='));
  assert.match(cookie, /HttpOnly; Secure; SameSite=Lax/);
  const session = await send('/api/auth/network/session', { headers: { cookie: cookie.split(';')[0] } });
  assert.deepEqual(await session.json(), { signedIn: true, available: true });
});

test('lobby seat tokens are scoped to the associated Network account', async () => {
  const data = new Map();
  const storage = { get: (key) => data.get(key), put: (key, value) => data.set(key, value) };
  const lobby = new MatchLobby({ storage }, {});
  const configured = { ...env, MATCHES: { idFromName: (name) => name, get: () => lobby } };
  const session = async (subject) => {
    const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(subject)
      .setIssuer('killer-among-us:web').setAudience('killer-among-us:web').setExpirationTime('1h')
      .sign(new TextEncoder().encode(env.NETWORK_SESSION_SECRET));
    return '__Host-kau-session=' + token;
  };
  const host = await session(networkSubject);
  const stranger = await session('22222222-2222-4222-8222-222222222222');
  assert.equal((await send('/api/lobby/create', { method: 'POST', headers: { cookie: host } }, configured)).status, 403);
  const response = await send('/api/lobby/create', {
    method: 'POST', headers: { cookie: host, origin, 'content-type': 'application/json', 'x-network-subject': 'forged' },
    body: JSON.stringify({ name: 'Host' }),
  }, configured);
  assert.equal(response.status, 200);
  const { code, playerToken, hostToken } = await response.json();
  const read = (cookie) => send('/api/lobby/' + code + '/state', { headers: { cookie, authorization: 'Bearer ' + playerToken } }, configured);
  assert.equal((await read(host)).status, 200);
  assert.equal((await read(stranger)).status, 401);
  const recovered = await send('/api/lobby/' + code + '/join', { method: 'POST', headers: { cookie: host, origin }, body: '{}' }, configured);
  assert.equal(recovered.status, 200);
  assert.equal((await recovered.json()).hostToken, hostToken);
});

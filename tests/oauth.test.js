import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { handleNetworkOAuth, ISSUER, refreshNetworkSession } from '../server/network-oauth.js';

const origin = 'https://game.example';
const prefix = '/api/auth/network';
const env = {
  CRASHOUT_OIDC_REDIRECT_URI: origin + prefix + '/callback',
  CRASHOUT_OIDC_CLIENT_ID: 'test-client',
  CRASHOUT_OIDC_CLIENT_SECRET: 'test-secret',
};
const subject = '38d8cf21-cc4b-43eb-bdcf-768e94820483';
const alternate = '58d8cf21-cc4b-43eb-bdcf-768e94820483';
const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
const keys = createLocalJWKSet({ keys: [await exportJWK(publicKey)] });

function sign(nonce, overrides = {}) {
  return new SignJWT({ nonce, preferred_username: 'Verified player' })
    .setProtectedHeader({ alg: 'ES256' }).setIssuer(overrides.issuer ?? ISSUER)
    .setAudience(overrides.audience ?? env.CRASHOUT_OIDC_CLIENT_ID).setSubject(overrides.subject ?? subject)
    .setIssuedAt().setExpirationTime(overrides.expiration ?? '5m').sign(privateKey);
}

function provider(settings = env, requestOrigin = origin) {
  const issuer = settings.CRASHOUT_OIDC_ISSUER ?? ISSUER;
  const flows = new Map();
  const sessions = [];
  const storage = {
    async createFlow(handle, flow) { flows.set(handle, flow); },
    async takeFlow(handle, state) {
      const found = flows.get(handle);
      if (!found || found.state !== state) return null;
      flows.delete(handle);
      return found;
    },
    async openSession(session) {
      sessions.push(session);
      return '__Host-kau-session=opaque; HttpOnly; Secure';
    },
  };
  const fetcher = async (url, options) => {
    assert.equal(url, issuer + '/oauth/token');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.authorization, 'Basic ' + btoa('test-client:test-secret'));
    assert.equal(options.body.get('grant_type'), 'authorization_code');
    const code = options.body.get('code');
    const result = codes.get(code);
    if (!result) return new Response(null, { status: 400 });
    assert.equal(options.body.get('code_verifier'), result.verifier);
    assert.equal(options.body.get('redirect_uri'), requestOrigin + prefix + '/callback');
    return Response.json({ access_token: 'access', expires_in: 3600, refresh_token: 'refresh', id_token: result.token });
  };
  const codes = new Map();
  const request = (path, headers) => handleNetworkOAuth(new Request(requestOrigin + prefix + path, { headers }), settings, storage, { fetcher, keys });
  async function start(query = '') {
    const response = await request('/start' + query);
    assert.equal(response.status, 302);
    const redirect = new URL(response.headers.get('location'));
    assert.equal(redirect.origin + redirect.pathname, issuer + '/oauth/authorize');
    assert.equal(redirect.searchParams.get('redirect_uri'), requestOrigin + prefix + '/callback');
    const cookie = response.headers.getSetCookie()[0].split(';')[0];
    const flow = flows.get(cookie.split('=')[1]);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(flow.verifier));
    assert.equal(redirect.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(redirect.searchParams.get('code_challenge'), Buffer.from(digest).toString('base64url'));
    assert.equal(redirect.searchParams.get('state'), flow.state);
    assert.equal(redirect.searchParams.get('nonce'), flow.nonce);
    assert.match(response.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax; Max-Age=600; Secure/);
    return { flow, cookie };
  }
  return { request, start, codes, sessions };
}

test('authorization code, state, nonce and PKCE establish a verified stable subject across logins', async () => {
  const f = provider();
  for (let i = 0; i < 2; i++) {
    const { flow, cookie } = await f.start();
    const code = 'test-code-' + i;
    f.codes.set(code, { verifier: flow.verifier, token: await sign(flow.nonce) });
    const path = '/callback?' + new URLSearchParams({ state: flow.state, code });
    const result = await f.request(path, { cookie });
    assert.equal(result.headers.get('location'), '/');
    assert.match(result.headers.getSetCookie()[0], /HttpOnly; Secure/);
    assert.equal((await f.request(path, { cookie })).headers.get('location'), '/?network=expired');
  }
  assert.equal(f.sessions.length, 2);
  assert.deepEqual(f.sessions[0].identity, { subject, name: 'Verified player' });
  assert.deepEqual(f.sessions[0].identity, f.sessions[1].identity);
});

test('staging starts, exchanges and validates identity with its own issuer', async () => {
  const issuer = 'https://staging.example/auth/v1';
  const staging = { ...env, CRASHOUT_OIDC_ISSUER: issuer };
  const f = provider(staging);
  for (const tokenIssuer of [issuer, ISSUER]) {
    const { flow, cookie } = await f.start();
    f.codes.set('code', { verifier: flow.verifier, token: await sign(flow.nonce, { issuer: tokenIssuer }) });
    const query = new URLSearchParams({ state: flow.state, code: 'code' });
    assert.equal((await f.request('/callback?' + query, { cookie })).headers.get('location'),
      tokenIssuer === issuer ? '/' : '/?network=failed');
  }
  assert.equal(f.sessions.length, 1);
  const session = await refreshNetworkSession(staging, f.sessions[0], Date.now(), { keys, fetcher: async (url) => {
    assert.equal(url, issuer + '/oauth/token');
    return Response.json({ expires_in: 3600, access_token: 'access', id_token: await sign(undefined, { issuer }) });
  } });
  assert.equal(session.identity.subject, subject);
});

test('both production hosts authenticate with their own callback and other hosts are rejected', async () => {
  const official = 'https://degenkillersclub.com';
  const settings = { ...env, CRASHOUT_OIDC_REDIRECT_URI: official + prefix + '/callback',
    CRASHOUT_OIDC_LEGACY_REDIRECT_URI: env.CRASHOUT_OIDC_REDIRECT_URI };
  for (const host of [official, origin]) {
    const f = provider(settings, host);
    const { flow, cookie } = await f.start();
    f.codes.set('valid', { verifier: flow.verifier, token: await sign(flow.nonce) });
    const result = await f.request('/callback?' + new URLSearchParams({ state: flow.state, code: 'valid' }), { cookie });
    assert.equal(result.headers.get('location'), '/');
    assert.equal(f.sessions[0].identity.subject, subject);
  }
  assert.equal((await provider(settings, 'https://degenkillersclub.com.example').request('/start')).status, 503);
});

test('an invalid issuer configuration disables sign-in without using the default issuer', async () => {
  for (const issuer of ['', 'http://staging.example/auth/v1', 'https://secret@staging.example/auth/v1']) {
    const f = provider({ ...env, CRASHOUT_OIDC_ISSUER: issuer });
    assert.equal((await f.request('/start')).status, 503);
  }
});

test('High FPS sign-in keeps a validated invite and uses a fixed return route', async () => {
  const f = provider();
  const { flow, cookie } = await f.start('?game=realtime&lobby=ABCD23&return=https://example.com');
  f.codes.set('realtime', { verifier: flow.verifier, token: await sign(flow.nonce) });
  const result = await f.request('/callback?' + new URLSearchParams({ state: flow.state, code: 'realtime' }), { cookie });
  assert.equal(result.headers.get('location'), '/realtime/?code=ABCD23');
  const cancelled = await f.start('?game=realtime&lobby=HELLO!');
  const cancelledResult = await f.request('/callback?state=' + cancelled.flow.state + '&error=access_denied', { cookie: cancelled.cookie });
  assert.equal(cancelledResult.headers.get('location'), '/realtime/?network=cancelled');
});

test('cancelled sign-in, missing cookie and mismatched state do not create a session', async () => {
  const f = provider();
  const { flow, cookie } = await f.start();
  assert.equal((await f.request('/start', { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await f.request('/callback?state=' + flow.state)).headers.get('location'), '/?network=expired');
  assert.equal((await f.request('/callback?state=' + 'A'.repeat(43) + '&code=bad', { cookie })).headers.get('location'), '/?network=expired');
  const result = await f.request('/callback?state=' + flow.state + '&error=access_denied', { cookie });
  assert.equal(result.headers.get('location'), '/?network=cancelled');
  assert.equal(f.sessions.length, 0);
});

test('wrong issuer, audience, signature, nonce and expired ID tokens fail closed', async () => {
  const f = provider();
  for (const invalid of ['issuer', 'audience', 'signature', 'nonce', 'expiration']) {
    const { flow, cookie } = await f.start();
    const overrides = { issuer: 'https://invalid.example', audience: 'other-client', expiration: '1m ago' };
    let token = await sign(invalid === 'nonce' ? 'invalid' : flow.nonce, { [invalid]: overrides[invalid] });
    if (invalid === 'signature') {
      const parts = token.split('.');
      parts[2] = (parts[2].startsWith('A') ? 'B' : 'A') + parts[2].slice(1);
      token = parts.join('.');
    }
    f.codes.set(invalid, { verifier: flow.verifier, token });
    const result = await f.request('/callback?' + new URLSearchParams({ state: flow.state, code: invalid }), { cookie });
    assert.equal(result.headers.get('location'), '/?network=failed');
  }
  assert.deepEqual(f.sessions, []);
});

test('refresh keeps the original subject and replaces rotated tokens, rejecting a changed subject', async () => {
  const session = { identity: { subject, name: 'Verified player' }, expires: 1, refreshToken: 'old' };
  const fetcher = identity => async (url, options) => {
    assert.equal(url, ISSUER + '/oauth/token');
    assert.equal(options.body.get('grant_type'), 'refresh_token');
    assert.equal(options.body.get('refresh_token'), 'old');
    return Response.json({ expires_in: 3600, access_token: 'new-access', refresh_token: 'new',
      id_token: await sign(undefined, { subject: identity }) });
  };
  const upgraded = await refreshNetworkSession(env, session, 200, { keys, fetcher: fetcher(subject) });
  assert.equal(upgraded.expires, 3_600_200);
  assert.equal(upgraded.refreshToken, 'new');
  assert.deepEqual(upgraded.identity, session.identity);
  await assert.rejects(refreshNetworkSession(env, session, 200, { keys, fetcher: fetcher(alternate) }), /subject changed/);
});

test('refresh without an ID token verifies through the configured userinfo endpoint', async () => {
  const session = { identity: { subject, name: '' }, refreshToken: 'old' };
  const refreshed = await refreshNetworkSession(env, session, 1, { keys, fetcher: async (url, options) => {
    if (url.endsWith('/oauth/token')) return Response.json({ expires_in: 300, access_token: 'access', refresh_token: 'new' });
    assert.equal(url, ISSUER + '/oauth/userinfo');
    assert.equal(options.headers.authorization, 'Bearer access');
    return Response.json({ sub: subject });
  } });
  assert.equal(refreshed.identity.subject, subject);
});

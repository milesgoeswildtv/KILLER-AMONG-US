import { createRemoteJWKSet, jwtVerify } from 'jose';

// CrashØut Network publishes these endpoints from its hosted OIDC discovery document.
export const ISSUER = 'https://qcmfnkuyinhfdxnuvneb.supabase.co/auth/v1';
const issuerKeys = new Map();
const encoder = new TextEncoder();
const flowCookie = '__Host-crashout-flow';
const callbackPath = '/api/auth/network/callback';
const flowSeconds = 600;
const lobbyCode = /^[A-HJ-NP-Z2-9]{6}$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function configuredIssuer(env) {
  const value = env.CRASHOUT_OIDC_ISSUER ?? ISSUER;
  try {
    const issuer = new URL(value);
    if (issuer.protocol === 'https:' && value === `${issuer.origin}/auth/v1`) return value;
  } catch {}
  return null;
}

function verificationKeys(issuer) {
  if (!issuerKeys.has(issuer)) {
    issuerKeys.set(issuer, createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)));
  }
  return issuerKeys.get(issuer);
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export const randomToken = (count = 32) => base64url(crypto.getRandomValues(new Uint8Array(count)));
export const tokenFormat = /^[A-Za-z0-9_-]{43}$/;

export function readCookie(req, name) {
  const value = (req.headers.get('cookie') || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(`${name}=`));
  return value?.slice(name.length + 1) ?? '';
}

export function secureCookie(name, value, maxAge, secure = true) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export function json(data, status = 200, extraHeaders = {}) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store', ...extraHeaders } });
}

function redirect(location, ...cookies) {
  const headers = new Headers({ location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  for (const value of cookies) headers.append('set-cookie', value);
  return new Response(null, { status: 302, headers });
}

function registeredCallback(env, origin) {
  if (!origin.startsWith('https://')) return null;
  const callback = origin + callbackPath;
  return [env.CRASHOUT_OIDC_REDIRECT_URI, env.CRASHOUT_OIDC_LEGACY_REDIRECT_URI].includes(callback)
    ? callback : null;
}

export function oauthAvailable(env, origin) {
  return Boolean(env.CRASHOUT_OIDC_CLIENT_ID && env.CRASHOUT_OIDC_CLIENT_SECRET &&
    registeredCallback(env, origin) && configuredIssuer(env));
}

async function exchange(env, issuer, params, fetcher) {
  const response = await fetcher(`${issuer}/oauth/token`, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    headers: {
      authorization: `Basic ${btoa(`${env.CRASHOUT_OIDC_CLIENT_ID}:${env.CRASHOUT_OIDC_CLIENT_SECRET}`)}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params),
  });
  if (!response.ok) {
    const error = new Error('Network token exchange failed.');
    error.permanent = [400, 401, 403].includes(response.status);
    throw error;
  }
  return response.json();
}

async function verifyIdentity(token, clientId, issuer, keys) {
  const { payload } = await jwtVerify(token, keys, {
    issuer, audience: clientId, algorithms: ['ES256', 'RS256'],
    requiredClaims: ['exp', 'iat', 'sub'], maxTokenAge: '10m', clockTolerance: 10,
  });
  if (!uuid.test(payload.sub) || (payload.azp && payload.azp !== clientId) ||
      (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== clientId)) {
    throw new Error('Invalid Network identity');
  }
  return payload;
}

function tokenRecord(tokens, identity, now) {
  if (!Number.isFinite(tokens.expires_in) || tokens.expires_in <= 0 || !tokens.access_token) {
    throw new Error('Invalid Network session');
  }
  return {
    identity,
    expires: now + tokens.expires_in * 1000,
    refreshToken: typeof tokens.refresh_token === 'string' ? tokens.refresh_token : null,
  };
}

export async function refreshNetworkSession(env, session, now, { fetcher = fetch, keys } = {}) {
  const issuer = configuredIssuer(env);
  if (!issuer) throw new Error('Invalid Network issuer');
  const tokens = await exchange(env, issuer, { grant_type: 'refresh_token', refresh_token: session.refreshToken }, fetcher);
  let identity;
  if (tokens.id_token) {
    const claims = await verifyIdentity(tokens.id_token, env.CRASHOUT_OIDC_CLIENT_ID, issuer, keys ?? verificationKeys(issuer));
    identity = claims.sub;
  } else {
    const response = await fetcher(`${issuer}/oauth/userinfo`, {
      redirect: 'manual', headers: { authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Network profile verification failed.');
    identity = (await response.json()).sub;
  }
  if (typeof identity !== 'string' || identity.toLowerCase() !== session.identity.subject) {
    const error = new Error('Network session subject changed.');
    error.permanent = true;
    throw error;
  }
  return tokenRecord(tokens, session.identity, now);
}

export async function handleNetworkOAuth(req, env, storage, { fetcher = fetch, keys } = {}) {
  const url = new URL(req.url);
  const isStart = url.pathname === '/api/auth/network/start';
  if (!isStart && url.pathname !== callbackPath) return null;
  if (req.method !== 'GET') return json({ error: 'Method not allowed.' }, 405);
  if (!oauthAvailable(env, url.origin)) return json({ error: 'CrashØut Network sign-in is unavailable on this origin.' }, 503);

  const issuer = configuredIssuer(env);
  const callbackUri = registeredCallback(env, url.origin);
  if (isStart) {
    if (req.headers.get('sec-fetch-site') === 'cross-site') return json({ error: 'Start sign-in from the game.' }, 403);
    const lobby = url.searchParams.get('lobby') ?? '';
    const flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken(48), callbackUri,
      lobby: lobbyCode.test(lobby) ? lobby : null, realtime: url.searchParams.get('game') === 'realtime' };
    const handle = randomToken();
    await storage.createFlow(handle, flow, flowSeconds);
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(flow.verifier))));
    const authorize = new URL(`${issuer}/oauth/authorize`);
    authorize.search = new URLSearchParams({
      client_id: env.CRASHOUT_OIDC_CLIENT_ID, response_type: 'code', redirect_uri: callbackUri,
      scope: 'openid profile', state: flow.state, nonce: flow.nonce,
      code_challenge: challenge, code_challenge_method: 'S256',
    });
    return redirect(authorize, secureCookie(flowCookie, handle, flowSeconds));
  }

  const clearFlow = secureCookie(flowCookie, '', 0);
  let destination = '/';
  let invite = null;
  const fail = reason => {
    const search = new URLSearchParams({ network: reason });
    if (destination === '/realtime/' && invite) search.set('code', invite);
    return redirect(destination + '?' + search, clearFlow);
  };
  try {
    const handle = readCookie(req, flowCookie);
    const state = url.searchParams.get('state');
    if (!tokenFormat.test(handle) || !tokenFormat.test(state ?? '')) return fail('expired');
    const flow = await storage.takeFlow(handle, state);
    if (!flow || (flow.callbackUri && flow.callbackUri !== callbackUri)) return fail('expired');
    destination = flow.realtime ? '/realtime/' : '/';
    invite = flow.lobby;
    if (url.searchParams.get('error') === 'access_denied') return fail('cancelled');
    const code = url.searchParams.get('code');
    if (!code || code.length > 2048) return fail('failed');
    const tokens = await exchange(env, issuer, {
      grant_type: 'authorization_code', code, redirect_uri: callbackUri, code_verifier: flow.verifier,
    }, fetcher);
    const claims = await verifyIdentity(tokens.id_token, env.CRASHOUT_OIDC_CLIENT_ID, issuer, keys ?? verificationKeys(issuer));
    if (claims.nonce !== flow.nonce) return fail('failed');
    const name = [claims.preferred_username, claims.name].find(value => typeof value === 'string' && value.trim());
    const identity = { subject: claims.sub.toLowerCase(), name: name?.trim().slice(0, 32) ?? '' };
    const session = await storage.openSession(tokenRecord(tokens, identity, Date.now()));
    const search = invite ? (flow.realtime ? '?code=' : '?lobby=') + invite : '';
    return redirect(destination + search, session, clearFlow);
  } catch {
    return fail('failed');
  }
}

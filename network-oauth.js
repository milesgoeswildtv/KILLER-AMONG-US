import { createRemoteJWKSet, jwtVerify } from 'jose';

const ISSUER = 'https://qcmfnkuyinhfdxnuvneb.supabase.co/auth/v1';
const jwks = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks.json`));
const transactionCookie = '__Host-crashout-flow';
const encoder = new TextEncoder();
const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const random = (count) => base64url(crypto.getRandomValues(new Uint8Array(count)));

export function readCookie(req, name) {
  const value = (req.headers.get('cookie') || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  try { return value ? decodeURIComponent(value.slice(name.length + 1)) : ''; }
  catch { return ''; }
}

export function secureCookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function networkJson(data, status = 200) {
  return Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
}

function redirect(location, ...cookies) {
  const headers = new Headers({ location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  for (const value of cookies) headers.append('set-cookie', value);
  return new Response(null, { status: 302, headers });
}

/** Return null for routes outside this adapter. The game owns session issuance. */
export async function handleNetworkOAuth(req, env, options) {
  const url = new URL(req.url);
  const { startPath, callbackPath, callbackUri, safeReturn, openSession } = options;
  if (![startPath, callbackPath].includes(url.pathname)) return null;
  if (req.method !== 'GET') return networkJson({ error: 'Method not allowed.' }, 405);

  const clientId = env.CRASHOUT_OIDC_CLIENT_ID;
  const clientSecret = env.CRASHOUT_OIDC_CLIENT_SECRET;
  if (!clientId || !clientSecret || !options.configured || callbackUri !== `${url.origin}${callbackPath}`) {
    return networkJson({ error: 'CrashØut Network sign-in is temporarily unavailable.' }, 503);
  }

  if (url.pathname === startPath) {
    if (req.headers.get('sec-fetch-site') === 'cross-site') {
      return networkJson({ error: 'Start sign-in from the game.' }, 403);
    }
    const state = random(32);
    const nonce = random(32);
    const verifier = random(48);
    const next = safeReturn(url.searchParams.get('next'));
    const flow = JSON.stringify({ state, nonce, verifier, next });
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier))));
    const authorize = new URL(`${ISSUER}/oauth/authorize`);
    authorize.search = new URLSearchParams({
      client_id: clientId, response_type: 'code', redirect_uri: callbackUri,
      scope: 'openid', state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
    });
    return redirect(authorize, secureCookie(transactionCookie, flow, 600));
  }

  const clearFlow = secureCookie(transactionCookie, '', 0);
  const fail = (reason) => redirect(options.errorPath + '?network=' + reason, clearFlow);
  try {
    const flow = JSON.parse(readCookie(req, transactionCookie) || '{}');
    const state = url.searchParams.get('state');
    if (!state || state !== flow.state || !flow.nonce || !flow.verifier) return fail('expired');
    if (url.searchParams.get('error') === 'access_denied') return fail('cancelled');
    const code = url.searchParams.get('code');
    if (!code || code.length > 2048) return fail('failed');
    const response = await fetch(`${ISSUER}/oauth/token`, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackUri, code_verifier: flow.verifier }),
    });
    if (!response.ok) throw new Error(`Network token endpoint returned ${response.status}`);
    const tokens = await response.json();
    const { payload } = await jwtVerify(tokens.id_token, jwks, {
      issuer: ISSUER, audience: clientId, algorithms: ['ES256', 'RS256'],
      requiredClaims: ['exp', 'iat', 'sub', 'nonce'], maxTokenAge: '10m', clockTolerance: 10,
    });
    if (payload.nonce !== flow.nonce || typeof payload.sub !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(payload.sub)) {
      throw new Error('Invalid Network identity claims');
    }
    const session = await openSession(payload);
    return redirect(safeReturn(flow.next), session, clearFlow);
  } catch (error) {
    console.warn('Network sign-in failed', error instanceof Error ? error.message : 'Unknown error');
    return fail('failed');
  }
}

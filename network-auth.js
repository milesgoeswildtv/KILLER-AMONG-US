import { SignJWT, jwtVerify } from 'jose';
import { handleNetworkOAuth, networkJson, readCookie, secureCookie } from './network-oauth.js';

const sessionCookie = '__Host-kau-session';
const sessionSeconds = 60 * 60 * 24 * 7;
const audience = 'killer-among-us:web';
const encoder = new TextEncoder();
const configured = (env) => Boolean(env.CRASHOUT_OIDC_CLIENT_ID && env.CRASHOUT_OIDC_CLIENT_SECRET &&
  env.CRASHOUT_OIDC_REDIRECT_URI && env.NETWORK_SESSION_SECRET?.length >= 32);

function gameReturn(next) {
  return ['/lobby.html', '/game.html'].includes(next) ? next : '/lobby.html';
}

export async function networkPlayer(req, env) {
  const token = readCookie(req, sessionCookie);
  if (!token || !configured(env)) return null;
  try {
    const { payload } = await jwtVerify(token, encoder.encode(env.NETWORK_SESSION_SECRET), {
      audience, issuer: audience, algorithms: ['HS256'], requiredClaims: ['exp', 'sub'],
    });
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch { return null; }
}

export async function handleNetworkAuth(req, env) {
  const url = new URL(req.url);
  if (url.pathname === '/api/auth/network/session' && req.method === 'GET') {
    return networkJson({ signedIn: Boolean(await networkPlayer(req, env)), available: configured(env) });
  }
  if (url.pathname === '/api/auth/network/logout' && req.method === 'POST') {
    if (req.headers.get('origin') !== url.origin) return networkJson({ error: 'Sign out from the game.' }, 403);
    return new Response(null, { status: 204, headers: {
      'cache-control': 'no-store', 'set-cookie': secureCookie(sessionCookie, '', 0),
    } });
  }
  return handleNetworkOAuth(req, env, {
    startPath: '/api/auth/network/start', callbackPath: '/api/auth/network/callback',
    callbackUri: env.CRASHOUT_OIDC_REDIRECT_URI, configured: configured(env),
    errorPath: '/lobby.html', safeReturn: gameReturn,
    async openSession(claims) {
      const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' })
        .setSubject(claims.sub).setAudience(audience).setIssuer(audience).setIssuedAt()
        .setExpirationTime(`${sessionSeconds}s`).sign(encoder.encode(env.NETWORK_SESSION_SECRET));
      return secureCookie(sessionCookie, token, sessionSeconds);
    },
  });
}

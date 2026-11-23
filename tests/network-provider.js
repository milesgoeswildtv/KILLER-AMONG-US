import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const issuer = 'https://qcmfnkuyinhfdxnuvneb.supabase.co/auth/v1';
export const networkSubject = '349f9307-2f6c-4005-9fab-eb6bd3127dca';

export async function simulateProvider(t, authorize, cookie) {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const jwk = { ...await exportJWK(publicKey), kid: 'fixture', alg: 'ES256', use: 'sig' };
  const state = authorize.searchParams.get('state');
  const nonce = authorize.searchParams.get('nonce');
  const clientId = authorize.searchParams.get('client_id');
  const cb = new URL(authorize.searchParams.get('redirect_uri'));
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const target = String(input);
    if (target === issuer + '/.well-known/jwks.json') return Response.json({ keys: [jwk] });
    assert.equal(target, issuer + '/oauth/token');
    assert.equal(init.body.get('redirect_uri'), cb.href);
    const verifier = init.body.get('code_verifier');
    assert.equal(createHash('sha256').update(verifier).digest('base64url'), authorize.searchParams.get('code_challenge'));
    const code = init.body.get('code');
    const claims = { nonce: code === 'bad-nonce' ? 'different-nonce' : nonce, name: 'Network Player' };
    const idToken = await new SignJWT(claims).setProtectedHeader({ alg: 'ES256', kid: 'fixture' })
      .setIssuer(issuer).setAudience(clientId).setSubject(networkSubject)
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    return Response.json({ id_token: idToken });
  });
  return (code) => {
    const target = new URL(cb);
    target.search = new URLSearchParams({ code, state });
    return new Request(target, { headers: { cookie } });
  };
}

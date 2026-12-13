import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearJwksCache } from '../dashboard/api/auth';
import { createDashboardApp } from '../dashboard/api/index';
import type { DashboardEnv } from '../dashboard/api/types';
import { createWallet } from '../src/db/wallets';
import { createTestDb, type MockD1Database } from './helpers/mock-d1';

const TEAM_DOMAIN = 'myteam.cloudflareaccess.com';
const AUD = 'aud-tag-finance-dashboard';
const OWNER_EMAIL = 'owner@example.com';

interface TestKeyPair {
  kid: string;
  privateKey: CryptoKey;
  publicJwk: JsonWebKey & { kid: string; alg: string; use: string };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function jsonToBase64Url(value: unknown): string {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

async function generateRsaKeyPair(kid: string): Promise<TestKeyPair> {
  const pair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;

  const exported = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey;
  return {
    kid,
    privateKey: pair.privateKey,
    publicJwk: {
      ...exported,
      kid,
      alg: 'RS256',
      use: 'sig',
    },
  };
}

async function signJwt(
  key: TestKeyPair,
  payloadOverrides: Record<string, unknown> = {},
  headerOverrides: Record<string, unknown> = {},
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid: key.kid, ...headerOverrides };
  const payload = {
    iss: `https://${TEAM_DOMAIN}`,
    aud: [AUD],
    email: OWNER_EMAIL,
    sub: 'user-owner-1',
    iat: nowSec - 10,
    exp: nowSec + 300,
    ...payloadOverrides,
  };
  const headerPart = jsonToBase64Url(header);
  const payloadPart = jsonToBase64Url(payload);
  const signingInput = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, signingInput);
  return `${headerPart}.${payloadPart}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

describe('Dashboard Worker Access & Local D1', () => {
  let key1: TestKeyPair;
  let key2: TestKeyPair;
  let db: MockD1Database;

  beforeAll(async () => {
    key1 = await generateRsaKeyPair('kid-1');
    key2 = await generateRsaKeyPair('kid-2');
  });

  beforeEach(() => {
    clearJwksCache();
    db = createTestDb();
  });

  afterEach(() => {
    db.close();
  });

  function baseEnv(overrides: Partial<DashboardEnv> = {}): DashboardEnv {
    return {
      ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
      ACCESS_AUD: AUD,
      ACCESS_ALLOWED_EMAIL: OWNER_EMAIL,
      ...overrides,
    };
  }

  it('fails closed with 503 before touching D1 when Access env is missing', async () => {
    const prepareSpy = vi.spyOn(db, 'prepare');
    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });

    const res = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/health'),
      { DB: db },
    );

    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await res.json()).toEqual({ ok: false, error: 'AUTH_NOT_CONFIGURED' });
    expect(prepareSpy).not.toHaveBeenCalled();
  });

  it('rejects missing, invalid, wrong-aud, wrong-iss, expired, and alg=none JWTs with 401', async () => {
    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });
    const env = baseEnv({ DB: db });

    const cases: Array<string | null> = [
      null,
      'not-a-jwt',
      `${jsonToBase64Url({ alg: 'none', typ: 'JWT' })}.${jsonToBase64Url({
        iss: `https://${TEAM_DOMAIN}`,
        aud: [AUD],
        email: OWNER_EMAIL,
        exp: Math.floor(Date.now() / 1000) + 300,
      })}.`,
      await signJwt(key1, { aud: ['wrong-aud'] }),
      await signJwt(key1, { iss: 'https://evil.cloudflareaccess.com' }),
      await signJwt(key1, { exp: Math.floor(Date.now() / 1000) - 5 }),
      await signJwt(key2), // unknown key when JWKS only has key1
    ];

    for (const token of cases) {
      const headers = new Headers();
      if (token) headers.set('Cf-Access-Jwt-Assertion', token);
      const res = await app.fetch(
        new Request('https://finance-dashboard.example.workers.dev/api/session', { headers }),
        env,
      );
      expect(res.status).toBe(401);
      expect(res.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await res.json()).toEqual({ ok: false, error: 'UNAUTHORIZED' });
    }
  });

  it('rejects valid JWT for an email outside ACCESS_ALLOWED_EMAIL with 403 before reading D1', async () => {
    const prepareSpy = vi.spyOn(db, 'prepare');
    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });
    const token = await signJwt(key1, { email: 'stranger@example.com' });

    const res = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/health', {
        headers: { 'Cf-Access-Jwt-Assertion': token },
      }),
      baseEnv({ DB: db }),
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(prepareSpy).not.toHaveBeenCalled();
  });

  it('allows owner JWT via header or CF_Authorization cookie, works without D1 and with local D1', async () => {
    await createWallet(db, {
      name: 'Tiền mặt',
      type: 'CASH',
      openingBalance: 1_000_000,
      openedOn: '2026-01-01',
    });

    const jwksFetcher = vi.fn(async () => ({ keys: [key1.publicJwk] }));
    const app = createDashboardApp({ jwksFetcher });
    const token = await signJwt(key1);

    // 1. Shell without D1 binding (via header)
    const shellRes = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/session', {
        headers: { 'Cf-Access-Jwt-Assertion': token },
      }),
      baseEnv(),
    );
    expect(shellRes.status).toBe(200);
    expect(shellRes.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await shellRes.json()).toEqual({
      ok: true,
      authenticated: true,
      email: OWNER_EMAIL,
      mode: 'read-only',
      dbBound: false,
      schemaVersion: null,
    });

    // 2. Local D1 attached (via CF_Authorization cookie) — reuses cached JWKS
    const localDbRes = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/health', {
        headers: { Cookie: `other=1; CF_Authorization=${encodeURIComponent(token)}` },
      }),
      baseEnv({ DB: db }),
    );
    expect(localDbRes.status).toBe(200);
    expect(await localDbRes.json()).toEqual({
      ok: true,
      service: 'finance-dashboard',
      mode: 'read-only',
      dbBound: true,
      schemaVersion: 1,
    });
    expect(jwksFetcher).toHaveBeenCalledTimes(1);
  });

  it('refreshes JWKS cache once on key rotation (unknown kid)', async () => {
    let callCount = 0;
    const jwksFetcher = vi.fn(async () => {
      callCount++;
      return callCount === 1
        ? { keys: [key1.publicJwk] }
        : { keys: [key1.publicJwk, key2.publicJwk] };
    });
    const app = createDashboardApp({ jwksFetcher });
    const env = baseEnv();

    const firstToken = await signJwt(key1);
    const res1 = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/health', {
        headers: { 'Cf-Access-Jwt-Assertion': firstToken },
      }),
      env,
    );
    expect(res1.status).toBe(200);

    const rotatedToken = await signJwt(key2);
    const res2 = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/health', {
        headers: { 'Cf-Access-Jwt-Assertion': rotatedToken },
      }),
      env,
    );
    expect(res2.status).toBe(200);
    expect(jwksFetcher).toHaveBeenCalledTimes(2);
  });

  it('rejects write methods with 405 and unknown /api routes with JSON 404', async () => {
    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });
    const token = await signJwt(key1);
    const env = baseEnv({ DB: db });

    const postRes = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/session', {
        method: 'POST',
        headers: { 'Cf-Access-Jwt-Assertion': token },
      }),
      env,
    );
    expect(postRes.status).toBe(405);
    expect(await postRes.json()).toEqual({ ok: false, error: 'METHOD_NOT_ALLOWED' });

    for (const path of ['/api', '/api/unknown']) {
      const notFoundRes = await app.fetch(
        new Request(`https://finance-dashboard.example.workers.dev${path}`, {
          headers: { 'Cf-Access-Jwt-Assertion': token },
        }),
        env,
      );
      expect(notFoundRes.status).toBe(404);
      expect(notFoundRes.headers.get('Cache-Control')).toBe('private, no-store');
      expect(await notFoundRes.json()).toEqual({ ok: false, error: 'NOT_FOUND' });
    }
  });

  it('delegates non-API paths to ASSETS fetcher for SPA routing', async () => {
    const assetsFetch = vi.fn(async () => new Response('<html>spa</html>', { status: 200 }));
    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });

    const res = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/transactions'),
      baseEnv({ ASSETS: { fetch: assetsFetch } as unknown as Fetcher }),
    );

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('<html>spa</html>');
    expect(assetsFetch).toHaveBeenCalledTimes(1);
  });
});

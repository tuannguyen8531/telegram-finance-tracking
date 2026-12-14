import type { AccessIdentity, DashboardEnv } from './types';

interface JwkKey extends JsonWebKey {
  kid?: string;
  alg?: string;
  kty: string;
}

interface JwksResponse {
  keys?: JwkKey[];
}

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface JwtPayload {
  aud?: string | string[];
  email?: string;
  exp?: number;
  iat?: number;
  iss?: string;
  nbf?: number;
  sub?: string;
}

export type JwksFetcher = (certsUrl: string) => Promise<JwksResponse>;

export interface AccessAuthOptions {
  jwksFetcher?: JwksFetcher;
  nowMs?: () => number;
}

export type AccessAuthResult =
  | { ok: true; identity: AccessIdentity }
  | { ok: false; status: 401 | 403 | 503; error: 'AUTH_NOT_CONFIGURED' | 'UNAUTHORIZED' | 'FORBIDDEN' };

const JWKS_TTL_MS = 10 * 60_000;
const JWKS_TIMEOUT_MS = 5_000;
const CLOCK_SKEW_SEC = 60;

interface CachedJwks {
  keys: JwkKey[];
  expiresAt: number;
}

const jwksCache = new Map<string, CachedJwks>();

export function clearJwksCache(): void {
  jwksCache.clear();
}

export function normalizeTeamDomain(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeJwtPart<T>(part: string): T | null {
  try {
    const json = new TextDecoder().decode(base64UrlToBytes(part));
    const parsed = JSON.parse(json) as unknown;
    return typeof parsed === 'object' && parsed !== null ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export function extractAccessJwt(request: Request): string | null {
  const headerToken = request.headers.get('Cf-Access-Jwt-Assertion')?.trim();
  if (headerToken) {
    return headerToken;
  }

  const cookieHeader = request.headers.get('Cookie');
  if (!cookieHeader) {
    return null;
  }

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === 'CF_Authorization') {
      const value = part.slice(idx + 1).trim();
      if (!value) return null;
      try {
        return decodeURIComponent(value);
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function defaultJwksFetcher(certsUrl: string): Promise<JwksResponse> {
  const res = await fetch(certsUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(JWKS_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`JWKS HTTP ${res.status}`);
  }
  return (await res.json()) as JwksResponse;
}

async function loadJwks(
  certsUrl: string,
  fetcher: JwksFetcher,
  nowMs: number,
  forceRefresh: boolean,
): Promise<JwkKey[]> {
  if (!forceRefresh) {
    const cached = jwksCache.get(certsUrl);
    if (cached && cached.expiresAt > nowMs) {
      return cached.keys;
    }
  }

  const data = await fetcher(certsUrl);
  const keys = Array.isArray(data.keys) ? data.keys : [];
  if (keys.length > 0) {
    jwksCache.set(certsUrl, {
      keys,
      expiresAt: nowMs + JWKS_TTL_MS,
    });
  }
  return keys;
}

async function verifySignature(
  alg: string,
  jwk: JwkKey,
  signingInput: Uint8Array<ArrayBuffer>,
  signature: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  if (alg === 'RS256' && jwk.kty === 'RSA') {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, signingInput);
  }

  if (alg === 'ES256' && jwk.kty === 'EC') {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, signingInput);
  }

  return false;
}

export async function verifyAccessRequest(
  request: Request,
  env: DashboardEnv,
  options?: AccessAuthOptions,
): Promise<AccessAuthResult> {
  const teamDomainRaw = env.ACCESS_TEAM_DOMAIN?.trim() ?? '';
  const expectedAud = env.ACCESS_AUD?.trim() ?? '';
  const allowedEmail = env.ACCESS_ALLOWED_EMAIL?.trim().toLowerCase() ?? '';

  if (!teamDomainRaw || !expectedAud || !allowedEmail) {
    return { ok: false, status: 503, error: 'AUTH_NOT_CONFIGURED' };
  }

  const token = extractAccessJwt(request);
  if (!token) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }

  const segments = token.split('.');
  if (segments.length !== 3) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }

  const [headerPart, payloadPart, sigPart] = segments as [string, string, string];
  const header = decodeJwtPart<JwtHeader>(headerPart);
  const payload = decodeJwtPart<JwtPayload>(payloadPart);

  if (!header || !payload) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }

  if (header.alg !== 'RS256' && header.alg !== 'ES256') {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }

  const nowMs = (options?.nowMs ?? Date.now)();
  const nowSec = Math.floor(nowMs / 1000);

  if (typeof payload.exp !== 'number' || nowSec >= payload.exp) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }
  if (typeof payload.nbf === 'number' && nowSec + CLOCK_SKEW_SEC < payload.nbf) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }

  const teamDomain = normalizeTeamDomain(teamDomainRaw);
  const expectedIssuer = `https://${teamDomain}`;
  if (payload.iss !== expectedIssuer) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }

  const audiences = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === 'string'
      ? [payload.aud]
      : [];
  if (!audiences.includes(expectedAud)) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }

  const certsUrl = `${expectedIssuer}/cdn-cgi/access/certs`;
  const fetcher = options?.jwksFetcher ?? defaultJwksFetcher;

  let keys: JwkKey[];
  try {
    keys = await loadJwks(certsUrl, fetcher, nowMs, false);
  } catch {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }

  let candidates = header.kid
    ? keys.filter((k) => k.kid === header.kid)
    : keys;

  if (candidates.length === 0 && header.kid) {
    try {
      keys = await loadJwks(certsUrl, fetcher, nowMs, true);
      candidates = keys.filter((k) => k.kid === header.kid);
    } catch {
      return { ok: false, status: 401, error: 'UNAUTHORIZED' };
    }
  }

  if (candidates.length === 0) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }

  const signingText = `${headerPart}.${payloadPart}`;
  const signingBytes = new Uint8Array(new ArrayBuffer(signingText.length));
  for (let i = 0; i < signingText.length; i++) {
    signingBytes[i] = signingText.charCodeAt(i);
  }

  let signatureBytes: Uint8Array<ArrayBuffer>;
  try {
    signatureBytes = base64UrlToBytes(sigPart);
  } catch {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }

  let verified = false;
  for (const jwk of candidates) {
    try {
      if (await verifySignature(header.alg, jwk, signingBytes, signatureBytes)) {
        verified = true;
        break;
      }
    } catch {
      // Try next candidate key if import/verify fails
    }
  }

  if (!verified) {
    return { ok: false, status: 401, error: 'UNAUTHORIZED' };
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!email || email !== allowedEmail) {
    return { ok: false, status: 403, error: 'FORBIDDEN' };
  }

  return {
    ok: true,
    identity: {
      email,
      sub: typeof payload.sub === 'string' ? payload.sub : '',
    },
  };
}

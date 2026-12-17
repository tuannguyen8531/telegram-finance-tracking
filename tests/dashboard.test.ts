import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearJwksCache } from '../dashboard/api/auth';
import { sanitizeCsvCell } from '../dashboard/api/csv';
import { formatIsoDateVi } from '../dashboard/src/format';
import { createDashboardApp } from '../dashboard/api/index';
import { classifyBudgetUiStatus } from '../dashboard/api/routes';
import type {
  DashboardBudgetsResponse,
  DashboardCategoriesResponse,
  DashboardComparisonResponse,
  DashboardDebtsResponse,
  DashboardEnv,
  DashboardOverviewResponse,
  DashboardTransactionDetailResponse,
  DashboardTransactionsResponse,
  DashboardWalletsResponse,
} from '../dashboard/api/types';
import { upsertBudget } from '../src/db/budgets';
import { listCategories } from '../src/db/categories';
import { createDebt, settleDebt } from '../src/db/debts';
import {
  createTransaction,
  getPeriodSummary,
  softDeleteTransaction,
} from '../src/db/transactions';
import { createWallet, listWalletsWithBalances } from '../src/db/wallets';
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

  it('protects backup data and mutations with Access, same-origin JSON and a custom header', async () => {
    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });
    const origin = 'https://finance-dashboard.example.workers.dev';
    const token = await signJwt(key1);
    const env = baseEnv({ DB: db });
    const headers = {
      'Cf-Access-Jwt-Assertion': token, Origin: origin,
      'X-Backup-Request': '1', 'Content-Type': 'application/json',
    };
    const call = (path: string, method: string, h: Record<string, string>) =>
      app.fetch(new Request(origin + '/api/backups' + path, { method, headers: h }), env);
    for (const path of ['', '/abc/pending', '/abc/sql', '/abc/sha256']) {
      expect((await call(path, 'GET', {})).status).toBe(401);
      expect((await call(path, 'GET', {
        'Cf-Access-Jwt-Assertion': await signJwt(key1, { email: 'wrong@example.org' }),
      })).status).toBe(403);
    }
    for (const path of ['', '/abc/advance']) {
      expect((await call(path, 'POST', {})).status).toBe(401);
      const invalidHeaders: Record<string, string>[] = [
        { Origin: 'https://foreign.example' }, { Origin: '' }, { 'Sec-Fetch-Site': 'cross-site' },
        { 'Content-Type': 'text/plain' }, { 'X-Backup-Request': '' },
      ];
      for (const bad of invalidHeaders) {
        expect((await call(path, 'POST', { ...headers, ...bad })).status).toBe(403);
      }
      expect((await call(path, 'POST', headers)).status).toBe(503);
    }
    expect((await call('/abc/sql', 'POST', headers)).status).toBe(405);
    const res = await call('', 'GET', headers);
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    expect(await res.json()).toMatchObject({ error: 'BACKUP_NOT_CONFIGURED' });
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

  it('reconciles /api/overview with Bot DB functions under 10 SQL queries', async () => {
    const wCash = await createWallet(db, {
      name: 'Tiền mặt',
      type: 'CASH',
      openingBalance: 5_000_000,
      openedOn: '2026-01-01',
    });
    const wBank = await createWallet(db, {
      name: 'VCB',
      type: 'BANK',
      openingBalance: 10_000_000,
      openedOn: '2026-01-01',
    });
    const expenseCats = await listCategories(db, { type: 'EXPENSE' });
    const incomeCats = await listCategories(db, { type: 'INCOME' });
    const foodCat = expenseCats[0]!;
    const salaryCat = incomeCats[0]!;

    // Previous month (2026-02): income 10tr, expense 4tr -> net +6tr
    await createTransaction(db, {
      date: '2026-02-28',
      type: 'INCOME',
      amount: 10_000_000,
      walletId: wBank.id,
      categoryId: salaryCat.id,
      note: 'Lương tháng 2',
    }, '2026-03-15');
    await createTransaction(db, {
      date: '2026-02-28',
      type: 'EXPENSE',
      amount: 4_000_000,
      walletId: wBank.id,
      categoryId: foodCat.id,
      note: 'Chi cuối tháng 2',
    }, '2026-03-15');

    // Target month (2026-03): income 12tr, expense 3tr, transfer 2tr, soft-deleted expense 1tr
    await createTransaction(db, {
      date: '2026-03-01',
      type: 'INCOME',
      amount: 12_000_000,
      walletId: wBank.id,
      categoryId: salaryCat.id,
      note: 'Lương tháng 3',
    }, '2026-03-15');
    await createTransaction(db, {
      date: '2026-03-05',
      type: 'EXPENSE',
      amount: 3_000_000,
      walletId: wCash.id,
      categoryId: foodCat.id,
      note: 'Ăn uống tháng 3',
    }, '2026-03-15');
    await createTransaction(db, {
      date: '2026-03-06',
      type: 'TRANSFER',
      amount: 2_000_000,
      walletId: wBank.id,
      toWalletId: wCash.id,
      note: 'Rút tiền mặt',
    }, '2026-03-15');
    const deletedTx = await createTransaction(db, {
      date: '2026-03-07',
      type: 'EXPENSE',
      amount: 1_000_000,
      walletId: wCash.id,
      categoryId: foodCat.id,
      note: 'Khoản xóa nhầm',
    }, '2026-03-15');
    await softDeleteTransaction(db, deletedTx.id, deletedTx.revision);
    await upsertBudget(db, { month: '2026-03', categoryId: foodCat.id, amount: 2_500_000 });

    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });
    const token = await signJwt(key1);
    const prepareSpy = vi.spyOn(db, 'prepare');

    const res = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/overview?month=2026-03', {
        headers: { 'Cf-Access-Jwt-Assertion': token },
      }),
      baseEnv({ DB: db }),
    );
    expect(res.status).toBe(200);
    expect(prepareSpy.mock.calls.length).toBeLessThan(10);

    const body = (await res.json()) as DashboardOverviewResponse;
    const botSummary = await getPeriodSummary(db, { month: '2026-03' });
    const botWallets = await listWalletsWithBalances(db, true);
    const botTotalAssets = botWallets.reduce((s, w) => s + w.balance, 0);

    expect(body.totalAssets).toBe(botTotalAssets);
    expect(body.wallets.totalAssets).toBe(botTotalAssets);
    expect(body.wallets.items.map(({ id, balance }) => ({ id, balance }))).toEqual(
      botWallets.map(({ id, balance }) => ({ id, balance })),
    );
    expect(body.summary.totalIncome).toBe(botSummary.totalIncome);
    expect(body.summary.totalExpense).toBe(botSummary.totalExpense);
    expect(body.summary.net).toBe(botSummary.net);
    expect(body.summary.transferCount).toBe(1);
    expect(body.trend).toHaveLength(6);
    expect(body.trend[5]).toMatchObject({ month: '2026-03', income: 12_000_000, expense: 3_000_000, net: 9_000_000 });
    expect(body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.dailyTrend).toHaveLength(7);
    expect(body.dailyTrend[6]?.date).toBe(body.today);
    expect(body.previousMonthComparison).toEqual({
      kind: 'percent',
      previousNet: 6_000_000,
      deltaVnd: 3_000_000,
      deltaPercent: 50,
    });
    expect(body.budgets[0]?.uiStatus).toBe('exceeded');
    expect(body.expenseByCategory[0]?.categoryId).toBe(foodCat.id);
    expect(body.recentTransactions.some((t) => t.id === deletedTx.id)).toBe(false);
  });

  it('supports filtered cursor pagination on /api/transactions and detail lookup', async () => {
    const w = await createWallet(db, {
      name: 'Tiền mặt',
      type: 'CASH',
      openingBalance: 1_000_000,
      openedOn: '2026-01-01',
    });
    const cat = (await listCategories(db, { type: 'EXPENSE' }))[0]!;

    const tx1 = await createTransaction(db, { date: '2026-03-01', type: 'EXPENSE', amount: 30_000, walletId: w.id, categoryId: cat.id, note: 'Cà phê 1' }, '2026-03-10');
    await createTransaction(db, { date: '2026-03-02', type: 'EXPENSE', amount: 40_000, walletId: w.id, categoryId: cat.id, note: 'Cà phê 2' }, '2026-03-10');
    await createTransaction(db, { date: '2026-03-03', type: 'EXPENSE', amount: 50_000, walletId: w.id, categoryId: cat.id, note: 'Cà phê 3' }, '2026-03-10');

    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });
    const token = await signJwt(key1);
    const headers = { 'Cf-Access-Jwt-Assertion': token };

    const badLimit = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/transactions?limit=101', { headers }),
      baseEnv({ DB: db }),
    );
    expect(badLimit.status).toBe(400);

    const page1Res = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/transactions?search=cà phê&limit=2', { headers }),
      baseEnv({ DB: db }),
    );
    const page1 = (await page1Res.json()) as DashboardTransactionsResponse;
    expect(page1.items.map((i) => i.amount)).toEqual([50_000, 40_000]);
    expect(page1.summary).toEqual({
      totalIncome: 0,
      totalExpense: 120_000,
      net: -120_000,
      count: 3,
    });
    expect(page1.prevCursor).toBeNull();
    expect(page1.nextCursor).not.toBeNull();

    const page2Res = await app.fetch(
      new Request(`https://finance-dashboard.example.workers.dev/api/transactions?search=cà phê&limit=2&cursor=${page1.nextCursor}`, { headers }),
      baseEnv({ DB: db }),
    );
    const page2 = (await page2Res.json()) as DashboardTransactionsResponse;
    expect(page2.items.map((i) => i.amount)).toEqual([30_000]);
    expect(page2.nextCursor).toBeNull();
    expect(page2.prevCursor).not.toBeNull();

    const detailRes = await app.fetch(
      new Request(`https://finance-dashboard.example.workers.dev/api/transactions/${tx1.id}`, { headers }),
      baseEnv({ DB: db }),
    );
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as DashboardTransactionDetailResponse;
    expect(detail.item.id).toBe(tx1.id);
    expect(detail.item.note).toBe('Cà phê 1');
  });

  it('returns wallets, categories, and exact budget UI thresholds before rounding', async () => {
    expect(classifyBudgetUiStatus(7999, 10000)).toBe('within');   // 79.99%
    expect(classifyBudgetUiStatus(8000, 10000)).toBe('warning');  // 80.00%
    expect(classifyBudgetUiStatus(9999, 10000)).toBe('warning');  // 99.99%
    expect(classifyBudgetUiStatus(10000, 10000)).toBe('reached'); // 100.00%
    expect(classifyBudgetUiStatus(11500, 10000)).toBe('exceeded');// 115.00%

    await createWallet(db, { name: 'VCB', type: 'BANK', openingBalance: 2_000_000, openedOn: '2026-01-01' });
    await upsertBudget(db, { month: '2026-03', amount: 2_000_000 });

    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });
    const token = await signJwt(key1);
    const headers = { 'Cf-Access-Jwt-Assertion': token };

    const [wRes, cRes, bRes] = await Promise.all([
      app.fetch(new Request('https://finance-dashboard.example.workers.dev/api/wallets', { headers }), baseEnv({ DB: db })),
      app.fetch(new Request('https://finance-dashboard.example.workers.dev/api/categories', { headers }), baseEnv({ DB: db })),
      app.fetch(new Request('https://finance-dashboard.example.workers.dev/api/budgets?month=2026-03', { headers }), baseEnv({ DB: db })),
    ]);

    const walletsBody = (await wRes.json()) as DashboardWalletsResponse;
    const catsBody = (await cRes.json()) as DashboardCategoriesResponse;
    const budgetsBody = (await bRes.json()) as DashboardBudgetsResponse;

    expect(walletsBody.totalAssets).toBe(2_000_000);
    expect(walletsBody.items).toHaveLength(1);
    expect(catsBody.items.length).toBeGreaterThanOrEqual(10);
    expect(budgetsBody.items).toHaveLength(1);
    expect(budgetsBody.items[0]?.uiStatus).toBe('within');
  });

  it('returns 401 instead of 500 for malformed percent-encoded CF_Authorization cookie', async () => {
    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });
    const res = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/health', {
        headers: { Cookie: 'CF_Authorization=%E0%A4%A' },
      }),
      baseEnv(),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: 'UNAUTHORIZED' });
  });

  it('exports the latest 3,000 transactions and flags only incomplete exports', async () => {
    const wallet = await createWallet(db, {
      name: 'Cash', type: 'CASH', openingBalance: 0, openedOn: '2026-01-01',
    });
    const [category] = await listCategories(db, { type: 'EXPENSE' });
    await db.prepare(`
      WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < 3001)
      INSERT INTO transactions (id, date, type, amount, wallet_id, category_id, created_at, updated_at)
      SELECT 'tx-' || n, CASE WHEN n = 1 THEN '2026-02-28' ELSE '2026-03-01' END,
        'EXPENSE', n, ?, ?, '2026-03-01T00:00:00Z', '2026-03-01T00:00:00Z' FROM seq
    `).bind(wallet.id, category!.id).run();

    const app = createDashboardApp({ jwksFetcher: async () => ({ keys: [key1.publicJwk] }) });
    const headers = { 'Cf-Access-Jwt-Assertion': await signJwt(key1) };
    for (const query of ['?month=2026-03', '']) {
      const url = 'https://finance-dashboard.example.workers.dev/api/transactions/export' + query;
      const res = await app.fetch(new Request(url, { headers }), baseEnv({ DB: db }));
      expect(res.status).toBe(200);
      expect(res.headers.get('X-Export-Count')).toBe('3000');
      expect(res.headers.get('X-Export-Truncated')).toBe(query ? null : '1');
      const rows = (await res.text()).trim().split('\r\n').slice(1);
      expect(rows).toHaveLength(3000);
      expect(new Set(rows).size).toBe(3000);
      expect(rows[0]).toMatch(/,tx-3001$/);
      expect(rows.at(-1)).toMatch(/,tx-2$/);
    }
  });

  it('sanitizes CSV formula cells and exports filtered UTF-8 BOM CSV on /api/transactions/export', async () => {
    expect(sanitizeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(sanitizeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeCsvCell('-1+1')).toBe("'-1+1");
    expect(sanitizeCsvCell('@HYPERLINK("http://evil")')).toBe(`"'@HYPERLINK(""http://evil"")"`);
    expect(sanitizeCsvCell('  =1+1')).toBe("'  =1+1");
    expect(sanitizeCsvCell('Cà phê, "bánh mì"')).toBe('"Cà phê, ""bánh mì"""');
    expect(sanitizeCsvCell(125000)).toBe('125000');

    const wCash = await createWallet(db, {
      name: 'Tiền mặt',
      type: 'CASH',
      openingBalance: 1_000_000,
      openedOn: '2026-01-01',
    });
    const cats = await listCategories(db, { type: 'EXPENSE' });
    const foodCat = cats[0]!;
    const otherCat = cats[1]!;

    await createTransaction(
      db,
      {
        date: '2026-03-05',
        type: 'EXPENSE',
        amount: 65_000,
        walletId: wCash.id,
        categoryId: foodCat.id,
        note: '=1+1, Phở bò',
      },
      '2026-03-10',
    );
    await createTransaction(
      db,
      {
        date: '2026-03-06',
        type: 'EXPENSE',
        amount: 200_000,
        walletId: wCash.id,
        categoryId: otherCat.id,
        note: 'Mua sách',
      },
      '2026-03-10',
    );
    const deleted = await createTransaction(
      db,
      {
        date: '2026-03-07',
        type: 'EXPENSE',
        amount: 99_000,
        walletId: wCash.id,
        categoryId: foodCat.id,
        note: 'Đã xóa',
      },
      '2026-03-10',
    );
    await softDeleteTransaction(db, deleted.id, deleted.revision);

    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });
    const token = await signJwt(key1);
    const headers = { 'Cf-Access-Jwt-Assertion': token };

    const res = await app.fetch(
      new Request(
        `https://finance-dashboard.example.workers.dev/api/transactions/export?fromDate=2026-03-01&toDate=2026-03-31&categoryId=${encodeURIComponent(foodCat.id)}`,
        { headers },
      ),
      baseEnv({ DB: db }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Content-Disposition')).toContain('so-thu-chi-2026-03-01_2026-03-31.csv');
    expect(res.headers.get('X-Export-Count')).toBe('1');

    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder('utf-8').decode(bytes);
    expect(text).toContain('65000');
    expect(text).toContain(`"'=1+1, Phở bò"`);
    expect(text).not.toContain('Mua sách');
    expect(text).not.toContain('Đã xóa');
  });

  it('compares two periods and expense categories on /api/compare', async () => {
    const wBank = await createWallet(db, {
      name: 'VCB',
      type: 'BANK',
      openingBalance: 10_000_000,
      openedOn: '2026-01-01',
    });
    const expenseCats = await listCategories(db, { type: 'EXPENSE' });
    const incomeCats = await listCategories(db, { type: 'INCOME' });
    const catA = expenseCats[0]!;
    const catB = expenseCats[1]!;
    const salaryCat = incomeCats[0]!;

    // Month B (2026-02): income 10tr, expense catA 2tr
    await createTransaction(
      db,
      { date: '2026-02-10', type: 'INCOME', amount: 10_000_000, walletId: wBank.id, categoryId: salaryCat.id, note: 'Lương T2' },
      '2026-03-20',
    );
    await createTransaction(
      db,
      { date: '2026-02-12', type: 'EXPENSE', amount: 2_000_000, walletId: wBank.id, categoryId: catA.id, note: 'Ăn T2' },
      '2026-03-20',
    );

    // Month A (2026-03): income 12tr, expense catA 3tr, catB 500k
    await createTransaction(
      db,
      { date: '2026-03-10', type: 'INCOME', amount: 12_000_000, walletId: wBank.id, categoryId: salaryCat.id, note: 'Lương T3' },
      '2026-03-20',
    );
    await createTransaction(
      db,
      { date: '2026-03-12', type: 'EXPENSE', amount: 3_000_000, walletId: wBank.id, categoryId: catA.id, note: 'Ăn T3' },
      '2026-03-20',
    );
    await createTransaction(
      db,
      { date: '2026-03-15', type: 'EXPENSE', amount: 500_000, walletId: wBank.id, categoryId: catB.id, note: 'Mua sắm T3' },
      '2026-03-20',
    );

    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });
    const token = await signJwt(key1);
    const headers = { 'Cf-Access-Jwt-Assertion': token };

    const badRes = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/compare?monthA=2026-13', { headers }),
      baseEnv({ DB: db }),
    );
    expect(badRes.status).toBe(400);

    const res = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/compare?monthA=2026-03&monthB=2026-02', {
        headers,
      }),
      baseEnv({ DB: db }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as DashboardComparisonResponse;

    expect(body.monthA).toBe('2026-03');
    expect(body.monthB).toBe('2026-02');
    expect(body.summaryA.totalExpense).toBe(3_500_000);
    expect(body.summaryB.totalExpense).toBe(2_000_000);
    expect(body.deltas).toEqual({
      incomeDelta: 2_000_000,
      incomeDeltaPercent: 20,
      expenseDelta: 1_500_000,
      expenseDeltaPercent: 75,
      netDelta: 500_000,
      netDeltaPercent: 6.3,
    });
    expect(body.expenseByCategory).toHaveLength(2);
    expect(body.expenseByCategory[0]).toMatchObject({
      categoryId: catA.id,
      amountA: 3_000_000,
      amountB: 2_000_000,
      delta: 1_000_000,
      deltaPercent: 50,
    });
    expect(body.expenseByCategory[1]).toMatchObject({
      categoryId: catB.id,
      amountA: 500_000,
      amountB: 0,
      delta: 500_000,
      deltaPercent: null,
    });
  });

  it('returns debts summary in overview and lists open and settled debts via /api/debts', async () => {
    const wBank = await createWallet(db, {
      name: 'Ngân hàng',
      type: 'BANK',
      openingBalance: 10_000_000,
      openedOn: '2026-01-01',
    });

    await createDebt(db, {
      direction: 'LENT',
      person: 'Minh',
      amount: 1_500_000,
      walletId: wBank.id,
      note: 'Ứng tiền ăn nhóm',
      dueDate: '2020-01-01',
    });
    await createDebt(db, {
      direction: 'BORROWED',
      person: 'Lan',
      amount: 500_000,
      walletId: wBank.id,
      note: 'Mượn tạm',
      dueDate: '2099-12-31',
    });
    const settled = await createDebt(db, {
      direction: 'LENT',
      person: 'Hùng',
      amount: 300_000,
      walletId: wBank.id,
      note: 'Đã trả xong',
    });
    await settleDebt(db, settled.id, '2026-03-10');

    const app = createDashboardApp({
      jwksFetcher: vi.fn(async () => ({ keys: [key1.publicJwk] })),
    });
    const token = await signJwt(key1);
    const headers = { 'Cf-Access-Jwt-Assertion': token };

    const openRes = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/debts', { headers }),
      baseEnv({ DB: db }),
    );
    expect(openRes.status).toBe(200);
    const openBody = (await openRes.json()) as DashboardDebtsResponse;
    expect(openBody.items).toHaveLength(2);
    expect(openBody.timezone).toBe('Asia/Ho_Chi_Minh');
    expect(openBody.wallets.totalAssets).toBe(10_300_000);
    expect(formatIsoDateVi('2026-12-16T17:30:00.000Z', 'Asia/Ho_Chi_Minh')).toBe('17/12/2026');
    expect(openBody.summary).toEqual({
      totalLent: 1_500_000,
      totalBorrowed: 500_000,
      net: 1_000_000,
      openCount: 2,
      lentCount: 1,
      borrowedCount: 1,
      overdueCount: 1,
    });

    const allRes = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/debts?includeSettled=1', {
        headers,
      }),
      baseEnv({ DB: db }),
    );
    expect(allRes.status).toBe(200);
    const allBody = (await allRes.json()) as DashboardDebtsResponse;
    expect(allBody.items).toHaveLength(3);
    expect(allBody.items.filter((d) => d.status === 'SETTLED')).toHaveLength(1);
    expect(allBody.summary.openCount).toBe(2);

    const ovRes = await app.fetch(
      new Request('https://finance-dashboard.example.workers.dev/api/overview?month=2026-03', {
        headers,
      }),
      baseEnv({ DB: db }),
    );
    expect(ovRes.status).toBe(200);
    const ovBody = (await ovRes.json()) as DashboardOverviewResponse;
    expect(ovBody.debts.summary).toEqual(openBody.summary);
    expect(ovBody.debts.openItems).toHaveLength(2);
    expect(ovBody.debts.openItems[0]?.person).toBe('Minh');
  });
});

import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare, convertV4MiniflareOptions, Response } from 'miniflare';
import { unstable_splitSqlQuery } from 'wrangler';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { verifyBackup } from '../scripts/backup-lib.mjs';

let mf, db, bucket, download;
const calls = [];
const signed = 'https://storage.example.test/export?secret=private';
const endpoint = 'https://api.cloudflare.com/client/v4/accounts/account/d1/database/ledger/export';

beforeAll(async () => {
  const code = stripTypeScriptTypes(readFileSync('dashboard/api/backup.ts', 'utf8'));
  mf = new Miniflare(convertV4MiniflareOptions({
    compatibilityDate: '2026-12-11',
    modules: true,
    script: code + `
      export default {
        async fetch(req, env) {
          try {
            if (req.method === 'POST') {
              const { step, digest } = await req.json();
              return Response.json(await verifyUpload(env.BACKUPS, step, digest));
            }
            const result = await advanceExport({
              accountId: 'account', databaseId: 'ledger', token: 'test', bucket: env.BACKUPS,
            }, new URL(req.url).searchParams.get('bookmark') || undefined);
            return Response.json(result);
          } catch (e) {
            return Response.json({ error: e.message }, { status: 500 });
          }
        },
      };`,
    d1Databases: ['DB'],
    r2Buckets: ['BACKUPS'],
    outboundService: async req => {
      calls.push([req.url, req.headers.get('authorization')]);
      if (req.url === signed) return download();
      if (req.url !== endpoint || req.method !== 'POST') throw new Error('Unexpected request');
      const body = await req.json();
      if (body.output_format !== 'polling') throw new Error('Expected polling');
      const result = body.current_bookmark === 'next'
        ? { success: true, status: 'complete', result: { signed_url: signed } }
        : { success: true, status: 'active', at_bookmark: 'next' };
      return Response.json({ success: true, result }, { status: result.status === 'active' ? 202 : 200 });
    },
  }));
  db = await mf.getD1Database('DB');
  bucket = await mf.getR2Bucket('BACKUPS');
  const schema = readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()
    .map(f => readFileSync(join('migrations', f), 'utf8')).join('\n');
  await db.batch(unstable_splitSqlQuery(schema).map(sql => db.prepare(sql)));
  await db.prepare("INSERT INTO wallets VALUES ('w','Ví','CASH',0,'2026-01-01',0,'x','x')").run();
}, 20000);

afterAll(async () => { await mf?.dispose(); });

async function poll(query = '?bookmark=next') {
  const step = await (await mf.dispatchFetch('https://test.local/' + query)).json();
  return step.status === 'uploaded' ? verify(step) : step;
}

async function verify(step, digest) {
  const file = await bucket.get(step.key);
  digest ??= file ? createHash('sha256').update(await file.bytes()).digest('hex') : '0'.repeat(64);
  return (await mf.dispatchFetch('https://test.local/verify', {
    method: 'POST', body: JSON.stringify({ step, digest }),
  })).json();
}

it('resumes an export, streams local D1 SQL into R2 and verifies a restore', async () => {
  const [lines] = await db.prepare('PRAGMA miniflare_d1_export(?,?,?);').bind(0, 0).raw();
  const sql = lines.join('\n');
  download = () => new Response(sql, { headers: { 'Content-Length': String(Buffer.byteLength(sql)) } });
  expect(await poll('')).toEqual({ status: 'active', bookmark: 'next' });
  const result = await poll();
  expect(result).toMatchObject({
    status: 'stored', size: Buffer.byteLength(sql),
    sha256: createHash('sha256').update(sql).digest('hex'),
  });
  expect(calls).toEqual([[endpoint, 'Bearer test'], [endpoint, 'Bearer test'], [signed, null]]);
  expect(JSON.stringify(result)).not.toContain('private');
  expect((await restore(result)).counts.wallets).toBe(1);
}, 20000);

async function restore(result) {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-r2-'));
  try {
    const path = join(dir, 'database.sql');
    writeFileSync(path, await (await bucket.get(result.key)).bytes());
    writeFileSync(path + '.sha256', result.sha256 + '\n');
    return await verifyBackup(path);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it('preserves the full contents of a 10,000 transaction dump', async () => {
  await db.prepare(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<10000)
    INSERT INTO transactions SELECT printf('%036d',n),'2026-01-01','EXPENSE',40000,'w',NULL,
    '10000000-0000-4000-8000-000000000005','Ăn trưa','2026-01-01','2026-01-01',NULL,1 FROM seq`).run();
  const [lines] = await db.prepare('PRAGMA miniflare_d1_export(?,?,?);').bind(0, 0).raw();
  const sql = lines.join('\n');
  download = () => new Response(sql, { headers: { 'Content-Length': String(Buffer.byteLength(sql)) } });
  const result = await poll();
  expect(result.size).toBeGreaterThan(1_000_000);
  expect(result.sha256).toBe(createHash('sha256').update(sql).digest('hex'));
  const report = await restore(result);
  expect(report.counts.transactions).toBe(10000);
  expect(report.total).toBe(-400_000_000);
}, 30000);

it('streams a 16 MiB file with a known length', async () => {
  const sql = '-- note\n'.repeat(2 ** 21);
  download = () => new Response(sql, { headers: { 'Content-Length': String(sql.length) } });
  const pending = await poll();
  expect(pending).toMatchObject({ status: 'stored', size: 16 * 1024 * 1024 });
  expect(pending.sha256).toBe(createHash('sha256').update(sql).digest('hex'));
  const file = await bucket.get(pending.key);
  expect(createHash('sha256').update(await file.bytes()).digest('hex'))
    .toBe(createHash('sha256').update(sql).digest('hex'));
}, 20000);

it('rejects failed, empty and non-SQL error downloads without adding objects', async () => {
  const before = await bucket.list();
  for (const response of [new Response('denied', { status: 403 }), new Response(''), new Response('unknown length'),
    new Response('{}', { headers: { 'Content-Type': 'application/json', 'Content-Length': '2' } })]) {
    download = () => response;
    expect(await poll()).toEqual({ error: 'INVALID_EXPORT_FILE' });
  }
  expect((await bucket.list()).objects).toHaveLength(before.objects.length);
});

it('rejects missing or changed objects between upload and verification', async () => {
  const key = 'sql/changed.sql';
  const initial = await bucket.put(key, 'first');
  const step = { status: 'uploaded', key, size: initial.size, etag: initial.etag };
  expect((await verify(step)).status).toBe('stored');
  expect((await verify(step, '0'.repeat(64))).error).toBeTruthy();
  await bucket.put(key, 'other');
  expect(await verify(step)).toEqual({ error: 'BACKUP_READ_FAILED' });
  await bucket.delete(key);
  expect(await verify(step)).toEqual({ error: 'BACKUP_READ_FAILED' });
});

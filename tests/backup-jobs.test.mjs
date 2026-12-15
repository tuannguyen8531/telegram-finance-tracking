import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { advanceBackup, cleanupBackups, listBackups, startBackup } from '../dashboard/api/backup-jobs';
import * as backup from '../dashboard/api/backup';

let mf, bucket, source, now, indexKey, folder, exportStep;
const zone = 'Asia/Ho_Chi_Minh';
const day = 86_400_000;
const start = (id, origin) => startBackup(source, id, zone, origin);
const digest = createHash('sha256').update('SELECT 1;').digest('hex');
const advance = async id => advanceBackup(source, id,
  (await read()).job.phase.status === 'uploaded' ? digest : undefined);
const read = async () => (await bucket.get(indexKey)).json();
const files = async () => (await bucket.list({ prefix: folder })).objects.map(o => o.key);

beforeAll(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: 'export default {}', r2Buckets: ['BACKUPS'],
  }));
  bucket = await mf.getR2Bucket('BACKUPS');
});
afterAll(async () => { await mf.dispose(); });
afterEach(() => vi.restoreAllMocks());

async function upload() {
  const key = folder + crypto.randomUUID() + '.sql';
  const { size, etag } = await bucket.put(key, 'SELECT 1;');
  return { status: 'uploaded', size, etag, key };
}

beforeEach(() => {
  now = Date.parse('2026-12-01T16:59:59Z');
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  source = { bucket, databaseId: crypto.randomUUID() };
  indexKey = 'backups/' + source.databaseId + '/index.json';
  folder = 'backups/' + source.databaseId + '/sql/';
  exportStep = vi.spyOn(backup, 'advanceExport').mockImplementation(async (_, bookmark) =>
    bookmark ? upload() : { status: 'active', bookmark: 'private-bookmark' });
});

async function complete(id, cleanup = true) {
  expect((await start(id)).job.status).toBe('active');
  now += 3000;
  expect((await advance(id)).job.status).toBe('uploaded');
  const result = await advance(id);
  expect(result.job.status).toBe('stored');
  if (cleanup) await cleanupBackups(source);
  return result;
}

it('serializes two tabs, resumes after midnight and ignores stale requests', async () => {
  const results = await Promise.all([start('first'), start('second')]);
  expect(exportStep).toHaveBeenCalledTimes(1);
  const id = results[0].job.id;
  expect(results[1].job.id).toBe(id);
  expect((await advance(id)).job.status).toBe('active');
  now += 3000;
  await Promise.all([advance(id), advance(id)]);
  expect(exportStep).toHaveBeenCalledTimes(2);
  expect(exportStep).toHaveBeenLastCalledWith(source, 'private-bookmark');
  expect((await advance('other')).job.status).toBe('uploaded');
  const state = await advance(id);
  expect(state.entries[0].day).toBe('2026-12-01');
  expect(JSON.stringify(results)).not.toContain('private-bookmark');
  expect(JSON.stringify(state)).not.toContain(folder);
  now += 70_000;
  await start(id);
  await start('auto', 'scheduled');
  expect(exportStep).toHaveBeenCalledTimes(2);
});

it('rotates only after publication and retries cleanup without touching other files', async () => {
  for (let i = 0; i < 8; i++) {
    await complete('day' + i, i !== 7);
    now += day - 3000;
  }
  const state = await listBackups(source);
  expect(state.entries.map(e => e.id)).toEqual(['day7','day6','day5','day4','day3','day2','day1']);
  expect(state.pendingCleanup).toBe(2);
  expect(await files()).toHaveLength(9);
  const fail = { ...source, bucket: {
    get: (...args) => bucket.get(...args), list: (...args) => bucket.list(...args),
    delete: async () => { throw Error('Unavailable'); },
  } };
  expect((await cleanupBackups(fail)).pendingCleanup).toBe(2);
  expect(await files()).toHaveLength(9);
  expect((await cleanupBackups(source)).pendingCleanup).toBe(0);
  expect(await files()).toHaveLength(7);
  now -= day - 70_000;
  await complete('same-day');
  expect((await read()).entries[0].id).toBe('same-day');
  await cleanupBackups(source);
  expect((await files()).sort()).toEqual((await read()).entries.map(e => e.key).sort());
});

it('keeps good backups on ambiguous starts and permits a new request after expiry', async () => {
  const good = await complete('good');
  now += 61_000;
  exportStep.mockRejectedValueOnce(Error('timeout'));
  const failed = await start('lost');
  expect(failed.job.status).toBe('unknown');
  expect(failed.entries).toEqual(good.entries);
  now += 61_000;
  expect((await start('new')).job.id).toBe('lost');
  now += 61_000;
  expect((await start('lost')).job.status).toBe('unknown');
  expect((await start('new')).job.id).toBe('new');
});

it('discards stale completion after lock takeover', async () => {
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  exportStep.mockImplementationOnce(() => { started.resolve(); return gate.promise; });
  const stale = start('stale');
  await started.promise;
  now += 121_000;
  await complete('owner');
  gate.resolve({ status: 'active', bookmark: 'late' });
  expect((await stale).job.id).toBe('owner');
  expect((await read()).entries[0].id).toBe('owner');
});

it('recovers from a lost index update and a failed verification without premature deletion', async () => {
  now -= 3600_000;
  await complete('old');
  now += 61_000;
  await start('replace');
  now += 3000;
  await advance('replace');
  const old = (await read()).entries;
  vi.spyOn(backup, 'verifyUpload').mockRejectedValueOnce(Error('read failed'));
  await advance('replace');
  expect((await read()).entries).toEqual(old);
  now += 16000;
  let writes = 0;
  const faulty = { ...source, bucket: {
    get: (...args) => bucket.get(...args),
    put: async (key, ...args) => {
      if (key === indexKey && ++writes === 2) throw Error('write failed');
      return bucket.put(key, ...args);
    },
  }};
  await advanceBackup(faulty, 'replace', digest);
  expect((await read()).entries).toEqual(old);
  await cleanupBackups(source);
  expect(await files()).toHaveLength(3);
  now += 121_000;
  expect((await advance('replace')).entries[0].id).toBe('replace');
  now = Math.max(now, new Date().getTime()) + 2 * day;
  await cleanupBackups(source);
  expect(await files()).toHaveLength(1);
});

it('leaves unconfirmed uploads pending and stops cleanup on invalid indexes', async () => {
  const good = await complete('good');
  now += 61_000;
  await start('large');
  now += 3000;
  await advance('large');
  const result = await advanceBackup(source, 'large');
  expect(result.job.status).toBe('uploaded');
  expect(result.entries).toEqual(good.entries);
  await bucket.put(indexKey, '{}');
  await expect(cleanupBackups(source)).rejects.toThrow('INVALID_BACKUP_INDEX');
  expect(await files()).toHaveLength(2);
});

it('backs off after download errors and allows takeover when an active job expires', async () => {
  const good = await complete('good');
  now += 61_000;
  await start('timeout');
  now += 31 * 60_000;
  expect((await advance('timeout')).job.status).toBe('expired');
  await start('new');
  exportStep.mockRejectedValue(Error('expired signed URL'));
  for (const status of ['active', 'active', 'failed']) {
    now += 16_000;
    const result = await advance('new');
    expect(result.job.status).toBe(status);
    expect(result.entries).toEqual(good.entries);
  }
});

it('protects fresh orphan uploads and published files during maintenance', async () => {
  await complete('one');
  const orphan = await upload();
  const saved = (await read()).entries[0];
  now = (await bucket.head(orphan.key)).uploaded.getTime() + 1;
  await cleanupBackups(source);
  expect(await files()).toHaveLength(2);
  now += day;
  await cleanupBackups(source);
  expect(await files()).toEqual([saved.key]);
});

it('publishes only once when two readers verify the same file', async () => {
  await start('race');
  now += 3000;
  await advance('race');
  const both = await Promise.all([advance('race'), advance('race')]);
  expect(both.some(r => r.entries.length === 1)).toBe(true);
  expect((await read()).entries).toHaveLength(1);
  expect((await read()).retired).toHaveLength(1);
});

it('refuses to start over when an index is lost but its SQL survives', async () => {
  await complete('safe');
  await bucket.delete(indexKey);
  now += 2 * day;
  await expect(start('next')).rejects.toThrow('MISSING_BACKUP_INDEX');
  await expect(cleanupBackups(source)).rejects.toThrow('MISSING_BACKUP_INDEX');
  expect(await files()).toHaveLength(1);
});

it('streams the exact staged object and rejects a wrong browser digest before rotation', async () => {
  const { backupFile } = await import('../dashboard/api/backup-jobs');
  const { browserChecksum } = await import('../dashboard/src/backups');
  const good = await complete('good');
  now += 61_000;
  await start('browser');
  now += 3000;
  await advance('browser');
  const pending = await backupFile(source, 'browser', 'pending');
  expect(await backupFile(source, 'browser', 'sql')).toBeNull();
  expect(await backupFile(source, 'other', 'pending')).toBeNull();
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(pending.body, {
    headers: { 'Content-Type': 'application/octet-stream' },
  }));
  const clientHash = await browserChecksum('browser', pending.size, new AbortController().signal);
  expect(clientHash).toBe(digest);
  const bad = await advanceBackup(source, 'browser', '0'.repeat(64));
  expect(bad.entries).toEqual(good.entries);
  expect(bad.pendingCleanup).toBe(0);
  now += 16000;
  const saved = await advanceBackup(source, 'browser', clientHash);
  expect(saved.entries[0].id).toBe('browser');
  expect(await backupFile(source, 'browser', 'pending')).toBeNull();
  const sql = await backupFile(source, 'browser', 'sql');
  const sha = await backupFile(source, 'browser', 'sha256');
  expect(await new Response(sql.body).text()).toBe('SELECT 1;');
  expect(sha.filename).toBe(sql.filename + '.sha256');
  expect(sha.body).toBe(digest + '\n');
});

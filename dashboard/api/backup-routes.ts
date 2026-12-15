import { Hono } from 'hono';
import { getTimezone } from '../../src/db/settings';
import { todayInTimezone } from '../../src/utils/datetime';
import { advanceBackup, backupFile, cleanupBackups, listBackups, startBackup } from './backup-jobs';
import type { BackupSource } from './backup';
import type { DashboardEnv } from './types';

const validId = /^[a-zA-Z0-9_-]{1,80}$/;
export const backupRoutes = new Hono<{
  Bindings: DashboardEnv;
  Variables: { source: BackupSource };
}>();

backupRoutes.use('*', async (c, next) => {
  const { BACKUPS, BACKUP_ACCOUNT_ID, BACKUP_DATABASE_ID, D1_EXPORT_TOKEN, DB } = c.env;
  if (!BACKUPS || !BACKUP_ACCOUNT_ID || !BACKUP_DATABASE_ID || !D1_EXPORT_TOKEN || !DB) {
    return c.json({ ok: false, error: 'BACKUP_NOT_CONFIGURED' }, 503);
  }
  c.set('source', {
    bucket: BACKUPS, accountId: BACKUP_ACCOUNT_ID,
    databaseId: BACKUP_DATABASE_ID, token: D1_EXPORT_TOKEN,
  });
  await next();
});

backupRoutes.onError((_err, c) => c.json({ ok: false, error: 'BACKUP_UNAVAILABLE' }, 503));

backupRoutes.get('/', async c => {
  const [state, timezone] = await Promise.all([listBackups(c.var.source), getTimezone(c.env.DB!)]);
  return c.json({ ...state, today: todayInTimezone(timezone), timezone, now: Date.now() });
});

backupRoutes.post('/', async c => {
  const body = await c.req.json().catch(() => null);
  if (typeof body?.id !== 'string' || !validId.test(body.id)) {
    return c.json({ ok: false, error: 'VALIDATION_ERROR' }, 400);
  }
  const timezone = await getTimezone(c.env.DB!);
  const state = await startBackup(c.var.source, body.id, timezone);
  return c.json({ ...state, now: Date.now() });
});

backupRoutes.post('/:id/advance', async c => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  if (!validId.test(id) || !body || typeof body !== 'object' || Array.isArray(body) ||
      (body.sha256 !== undefined && (typeof body.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(body.sha256)))) {
    return c.json({ ok: false, error: 'VALIDATION_ERROR' }, 400);
  }
  const source = c.var.source;
  if (body.cleanup === true) {
    const state = await listBackups(source);
    if (state.job?.id !== id) return c.json({ ok: false, error: 'STALE_JOB' }, 409);
    return c.json({ ...await cleanupBackups(source), now: Date.now() });
  }
  return c.json({ ...await advanceBackup(source, id, body.sha256), now: Date.now() });
});

backupRoutes.get('/:id/:kind', async c => {
  const { id, kind } = c.req.param();
  if (!validId.test(id) || (kind !== 'sql' && kind !== 'sha256' && kind !== 'pending')) {
    return c.json({ ok: false, error: 'NOT_FOUND' }, 404);
  }
  const file = await backupFile(c.var.source, id, kind);
  if (!file) return c.json({ ok: false, error: 'NOT_FOUND' }, 404);
  return new Response(file.body, { headers: {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${file.filename}"`,
    'Content-Length': String(file.size),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store, no-transform',
  } });
});

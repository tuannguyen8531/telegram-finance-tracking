import { AppError } from '../errors';
import type { Setting } from '../types';
import { DEFAULT_TIMEZONE } from '../utils/datetime';

export async function listSettings(db: D1Database): Promise<Setting[]> {
  const { results } = await db
    .prepare('SELECT key, value FROM settings ORDER BY key ASC')
    .all<{ key: string; value: string }>();
  return results;
}

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind(key)
    .first<{ value: string }>();
  return row ? row.value : null;
}

export async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    .bind(key, value)
    .run();
}

export async function getTimezone(db: D1Database): Promise<string> {
  const tz = await getSetting(db, 'timezone');
  return tz && tz.trim().length > 0 ? tz.trim() : DEFAULT_TIMEZONE;
}

export async function getDefaultWalletId(db: D1Database): Promise<string | null> {
  const id = await getSetting(db, 'defaultWalletId');
  return id && id.trim().length > 0 ? id.trim() : null;
}

export async function setDefaultWalletId(db: D1Database, walletId: string): Promise<void> {
  await setSetting(db, 'defaultWalletId', walletId);
}

export async function verifySchemaVersion(db: D1Database): Promise<void> {
  const version = await getSetting(db, 'schemaVersion');
  if (version !== '1') {
    throw new AppError('STORAGE_ERROR', 'Cơ sở dữ liệu chưa được khởi tạo đúng schema version 1.');
  }
}

import { shortToken } from '../utils/crypto';
import { nowIso } from '../utils/datetime';

interface PendingRow {
  id: string;
  chat_id: string;
  action_type: string;
  payload_json: string;
  expires_at: string;
  created_at: string;
}

export async function createPendingAction<T>(
  db: D1Database,
  chatId: string,
  actionType: string,
  payload: T,
  ttlMinutes = 15,
): Promise<string> {
  const id = shortToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000).toISOString();

  await db
    .prepare(
      `INSERT INTO telegram_pending_actions (id, chat_id, action_type, payload_json, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, chatId, actionType, JSON.stringify(payload), expiresAt, now.toISOString())
    .run();

  return id;
}

export async function consumePendingAction<T>(
  db: D1Database,
  id: string,
  chatId: string,
): Promise<{ actionType: string; payload: T } | null> {
  const row = await db
    .prepare(
      `SELECT * FROM telegram_pending_actions
       WHERE id = ? AND chat_id = ?`,
    )
    .bind(id, chatId)
    .first<PendingRow>();

  if (!row) {
    return null;
  }

  await db
    .prepare('DELETE FROM telegram_pending_actions WHERE id = ? AND chat_id = ?')
    .bind(id, chatId)
    .run();

  if (row.expires_at < nowIso()) {
    return null;
  }

  return {
    actionType: row.action_type,
    payload: JSON.parse(row.payload_json) as T,
  };
}

export async function deletePendingAction(
  db: D1Database,
  id: string,
  chatId: string,
): Promise<boolean> {
  const result = await db
    .prepare('DELETE FROM telegram_pending_actions WHERE id = ? AND chat_id = ?')
    .bind(id, chatId)
    .run();
  return (result.meta?.changes ?? 0) > 0;
}

export async function pruneExpiredPendingActions(db: D1Database): Promise<void> {
  await db
    .prepare('DELETE FROM telegram_pending_actions WHERE expires_at < ?')
    .bind(nowIso())
    .run();
}

/**
 * Atomically records a Telegram update_id and returns true if this is the first time
 * it is seen, or false if it was already processed (webhook retry deduplication).
 */
export async function tryMarkUpdateProcessed(
  db: D1Database,
  updateId: number,
): Promise<boolean> {
  const result = await db
    .prepare(
      'INSERT OR IGNORE INTO telegram_processed_updates (update_id, processed_at) VALUES (?, ?)',
    )
    .bind(updateId, nowIso())
    .run();
  return (result.meta?.changes ?? 0) > 0;
}

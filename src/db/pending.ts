import { LIMITS_CONFIG } from '../config';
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

// Only one of the two buttons can consume this message, even with concurrent callbacks.
export async function takeIntentChoice(db: D1Database, id: string, chatId: string): Promise<{ text: string; repliedToId?: number } | null> {
  const row = await db.prepare(
    `DELETE FROM telegram_pending_actions
     WHERE id = ? AND chat_id = ? AND action_type = 'CHOOSE_INTENT' AND expires_at >= ?
     RETURNING payload_json`,
  ).bind(id, chatId, nowIso()).first<{ payload_json: string }>();
  return row ? JSON.parse(row.payload_json) : null;
}

export async function getPendingAction<T>(
  db: D1Database,
  id: string,
  chatId: string,
): Promise<{ id: string; actionType: string; payload: T } | null> {
  const row = await db
    .prepare(
      `SELECT * FROM telegram_pending_actions
       WHERE id = ? AND chat_id = ?`,
    )
    .bind(id, chatId)
    .first<PendingRow>();

  if (!row || row.expires_at < nowIso() || row.action_type !== 'CREATE_TRANSACTION') return null;

  return {
    id: row.id,
    actionType: row.action_type,
    payload: JSON.parse(row.payload_json) as T,
  };
}

export async function updatePendingAction<T>(
  db: D1Database,
  id: string,
  chatId: string,
  payload: T,
  ttlMinutes = 15,
): Promise<boolean> {
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
  const result = await db
    .prepare(
      `UPDATE telegram_pending_actions
       SET payload_json = ?, expires_at = ?
       WHERE id = ? AND chat_id = ? AND action_type = 'CREATE_TRANSACTION' AND expires_at >= ?`,
    )
    .bind(JSON.stringify(payload), expiresAt, id, chatId, nowIso())
    .run();
  return (result.meta?.changes ?? 0) > 0;
}

export async function findPendingActionByMessageId<T extends { previewMessageId?: number }>(
  db: D1Database,
  chatId: string,
  messageId: number,
): Promise<{ id: string; actionType: string; payload: T } | null> {
  const now = nowIso();
  const result = await db
    .prepare(
      `SELECT * FROM telegram_pending_actions
       WHERE chat_id = ? AND action_type = 'CREATE_TRANSACTION' AND expires_at >= ?
       ORDER BY created_at DESC
       LIMIT 20`,
    )
    .bind(chatId, now)
    .all<PendingRow>();

  for (const row of result.results ?? []) {
    try {
      const parsed = JSON.parse(row.payload_json) as T;
      if (parsed && parsed.previewMessageId === messageId) {
        return {
          id: row.id,
          actionType: row.action_type,
          payload: parsed,
        };
      }
    } catch {
      // Ignore malformed rows
    }
  }

  return null;
}

// Use the same snapshot for the guarded insert and status update. A concurrent edit
// must keep the newer preview available for confirmation.
export function pendingConfirmation(db: D1Database, id: string, chatId: string, payload: unknown) {
  const match = "id = ? AND chat_id = ? AND action_type = 'CREATE_TRANSACTION' AND payload_json = ? AND expires_at >= ?";
  const bindings = [id, chatId, JSON.stringify(payload), nowIso()];
  return {
    existsSql: `SELECT 1 FROM telegram_pending_actions WHERE ${match}`,
    bindings,
    write: db.prepare(`UPDATE telegram_pending_actions SET action_type = 'SAVED', payload_json = '{}' WHERE ${match}`).bind(...bindings),
  };
}

export async function cancelPendingAction(
  db: D1Database,
  id: string,
  chatId: string,
): Promise<boolean> {
  const result = await db
    .prepare(`UPDATE telegram_pending_actions SET action_type = 'CANCELLED', payload_json = '{}'
              WHERE id = ? AND chat_id = ? AND action_type = 'CREATE_TRANSACTION' AND expires_at >= ?`)
    .bind(id, chatId, nowIso())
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

export async function pruneOldProcessedUpdates(
  db: D1Database,
  retentionDays: number = LIMITS_CONFIG.draftRetentionDays,
): Promise<void> {
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
  await db
    .prepare('DELETE FROM telegram_processed_updates WHERE processed_at < ?')
    .bind(cutoff)
    .run();
}

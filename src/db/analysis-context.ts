const recent = 5 * 60_000;
const retention = 7 * 86_400_000;

export interface AnalysisThread {
  userId: string;
  repliedToId?: number;
}

export async function loadAnalysisContext(db: D1Database, chat: string, thread: AnalysisThread) {
  const reply = thread.repliedToId;
  const row = await db.prepare(
    `SELECT plans_json FROM telegram_analysis_context
     WHERE chat_id = ? AND user_id = ? AND created_at > ?
     ${reply === undefined ? 'ORDER BY created_at DESC, message_id DESC' : 'AND message_id = ?'}
     LIMIT 1`,
  ).bind(chat, thread.userId, Date.now() - (reply === undefined ? recent : retention),
    ...(reply === undefined ? [] : [reply])).first<{ plans_json: string }>();
  return row ? JSON.parse(row.plans_json) as unknown : undefined;
}

export async function saveAnalysisContext(
  db: D1Database, chat: string, user: string, ids: number[], plans: unknown[],
) {
  if (!ids.length || !plans.length) return;
  const json = JSON.stringify(plans);
  const now = Date.now();
  await db.batch(ids.map(id => db.prepare(
    `INSERT INTO telegram_analysis_context (chat_id, user_id, message_id, plans_json, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).bind(chat, user, id, json, now)));
}

export function pruneAnalysisContext(db: D1Database) {
  return db.prepare('DELETE FROM telegram_analysis_context WHERE created_at <= ?')
    .bind(Date.now() - retention).run();
}

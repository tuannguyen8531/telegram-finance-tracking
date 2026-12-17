CREATE TABLE IF NOT EXISTS telegram_analysis_context (
  chat_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  message_id INTEGER NOT NULL,
  plans_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, user_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_analysis_context_recent
  ON telegram_analysis_context(chat_id, user_id, created_at DESC, message_id DESC);
CREATE INDEX IF NOT EXISTS idx_analysis_context_cleanup ON telegram_analysis_context(created_at);

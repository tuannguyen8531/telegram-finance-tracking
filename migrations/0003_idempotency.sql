-- Track processed Telegram update_id values to prevent duplicate processing on webhook retries

CREATE TABLE IF NOT EXISTS telegram_processed_updates (
  update_id INTEGER PRIMARY KEY,
  processed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telegram_processed_updates_at
  ON telegram_processed_updates (processed_at);

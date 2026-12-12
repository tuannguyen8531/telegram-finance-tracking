-- Phase 2C: Quick transaction templates for 1-tap recording
CREATE TABLE IF NOT EXISTS quick_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('INCOME', 'EXPENSE', 'TRANSFER')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  wallet_id TEXT NOT NULL REFERENCES wallets(id),
  to_wallet_id TEXT REFERENCES wallets(id),
  category_id TEXT REFERENCES categories(id),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (
    (type = 'TRANSFER' AND to_wallet_id IS NOT NULL AND to_wallet_id != wallet_id AND category_id IS NULL)
    OR
    (type IN ('INCOME', 'EXPENSE') AND to_wallet_id IS NULL AND category_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_quick_templates_name
  ON quick_templates (name);

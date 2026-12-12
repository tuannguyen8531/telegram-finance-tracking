-- Phase 2+: Personal debt / lent / group advance tracker
CREATE TABLE IF NOT EXISTS debts (
  id TEXT PRIMARY KEY,
  direction TEXT NOT NULL CHECK (direction IN ('LENT', 'BORROWED')),
  person TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  wallet_id TEXT NOT NULL REFERENCES wallets(id),
  note TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SETTLED')),
  settled_at TEXT,
  settled_tx_id TEXT REFERENCES transactions(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_debts_status_created
  ON debts (status, created_at DESC);

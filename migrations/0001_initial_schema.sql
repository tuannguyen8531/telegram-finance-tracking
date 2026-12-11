-- Schema version 1 for Personal Finance Tracker (Cloudflare D1 / SQLite)
-- Mirrors docs/database.md with native SQLite integrity constraints.

PRAGMA foreign_keys = ON;

-- 1. Wallets
CREATE TABLE IF NOT EXISTS wallets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('CASH', 'BANK', 'EWALLET', 'OTHER')),
  opening_balance INTEGER NOT NULL,
  opened_on TEXT NOT NULL CHECK (length(opened_on) = 10),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wallets_archived_name
  ON wallets (is_archived, name);

-- 2. Categories
CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('INCOME', 'EXPENSE')),
  icon TEXT NOT NULL,
  color TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_categories_type_order
  ON categories (type, is_archived, sort_order);

-- 3. Transactions
CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL CHECK (length(date) = 10),
  type TEXT NOT NULL CHECK (type IN ('INCOME', 'EXPENSE', 'TRANSFER')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  wallet_id TEXT NOT NULL REFERENCES wallets(id),
  to_wallet_id TEXT REFERENCES wallets(id),
  category_id TEXT REFERENCES categories(id),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  CHECK (
    (type = 'TRANSFER' AND to_wallet_id IS NOT NULL AND to_wallet_id != wallet_id AND category_id IS NULL)
    OR
    (type IN ('INCOME', 'EXPENSE') AND to_wallet_id IS NULL AND category_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_transactions_active_date
  ON transactions (date DESC, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_active_wallet
  ON transactions (wallet_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_active_to_wallet
  ON transactions (to_wallet_id)
  WHERE deleted_at IS NULL AND to_wallet_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_active_category_date
  ON transactions (category_id, date)
  WHERE deleted_at IS NULL AND category_id IS NOT NULL;

-- 4. Budgets
CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL CHECK (length(month) = 7),
  category_id TEXT REFERENCES categories(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0)
);

-- Enforce unique active budget per (month, category_id), including total budget (category_id IS NULL)
CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_active_unique
  ON budgets (month, COALESCE(category_id, ''))
  WHERE deleted_at IS NULL;

-- 5. Settings
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 6. Internal operational table for Telegram inline button confirmations (stateless across Workers isolates)
CREATE TABLE IF NOT EXISTS telegram_pending_actions (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telegram_pending_expires
  ON telegram_pending_actions (expires_at);

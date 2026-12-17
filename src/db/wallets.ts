import { AppError } from '../errors';
import type { Wallet, WalletType, WalletWithBalance } from '../types';
import { newId } from '../utils/crypto';
import { nowIso } from '../utils/datetime';
import { normalizeVietnamese } from '../utils/format';
import {
  assertCalendarDate,
  assertNonEmptyString,
  assertSafeInteger,
  assertWalletType,
} from '../utils/validation';

interface WalletRow {
  id: string;
  name: string;
  type: WalletType;
  opening_balance: number;
  opened_on: string;
  is_archived: number;
  created_at: string;
  updated_at: string;
}

interface WalletBalanceRow extends WalletRow {
  balance: number;
}

function mapWallet(row: WalletRow): Wallet {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    openingBalance: row.opening_balance,
    openedOn: row.opened_on,
    isArchived: row.is_archived === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listWallets(
  db: D1Database,
  includeArchived = false,
): Promise<Wallet[]> {
  const sql = includeArchived
    ? `SELECT w.* FROM wallets w
       LEFT JOIN settings s ON s.key = 'defaultWalletId'
       ORDER BY w.is_archived ASC, CASE WHEN w.id = s.value THEN 0 ELSE 1 END, w.name ASC`
    : `SELECT w.* FROM wallets w
       LEFT JOIN settings s ON s.key = 'defaultWalletId'
       WHERE w.is_archived = 0
       ORDER BY CASE WHEN w.id = s.value THEN 0 ELSE 1 END, w.name ASC`;
  const { results } = await db.prepare(sql).all<WalletRow>();
  return results.map(mapWallet);
}

export async function getEffectiveDefaultWalletId(db: D1Database): Promise<string | undefined> {
  const row = await db
    .prepare(
      `SELECT w.id FROM wallets w
       LEFT JOIN settings s ON s.key = 'defaultWalletId'
       WHERE w.is_archived = 0
       ORDER BY CASE WHEN w.id = s.value THEN 0 ELSE 1 END, w.name ASC
       LIMIT 1`,
    )
    .first<{ id: string }>();
  return row?.id;
}

const balanceColumn = `
  w.opening_balance
  + COALESCE((
      SELECT SUM(
        CASE
          WHEN t.type = 'INCOME' AND t.wallet_id = w.id THEN t.amount
          WHEN t.type = 'EXPENSE' AND t.wallet_id = w.id THEN -t.amount
          WHEN t.type = 'TRANSFER' AND t.wallet_id = w.id THEN -t.amount
          WHEN t.type = 'TRANSFER' AND t.to_wallet_id = w.id THEN t.amount
          ELSE 0
        END
      )
      FROM transactions t
      WHERE t.deleted_at IS NULL
        AND (t.wallet_id = w.id OR t.to_wallet_id = w.id)
    ), 0) AS balance`;

// One snapshot for both the displayed wallets and the total including archived balances.
export async function getWalletOverview(db: D1Database) {
  const { results } = await db.prepare(`
    SELECT w.id, w.name, w.type, w.is_archived, w.id = s.value AS is_default,
           ${balanceColumn}
    FROM wallets w LEFT JOIN settings s ON s.key = 'defaultWalletId'
    ORDER BY w.is_archived ASC, w.name ASC
  `).all<Pick<WalletBalanceRow, 'id' | 'name' | 'type' | 'is_archived' | 'balance'> & {
    is_default: number | null;
  }>();
  const activeWallets = results.filter(w => !w.is_archived);
  return {
    activeWallets,
    totalAssets: results.reduce((sum, w) => sum + w.balance, 0),
    effectiveDefaultId: activeWallets.find(w => w.is_default)?.id ?? activeWallets[0]?.id,
  };
}

/**
 * Dynamically calculates current wallet balances from opening_balance + active transactions.
 * Balances are never persisted in storage, matching docs/database.md.
 */
export async function listWalletsWithBalances(
  db: D1Database,
  includeArchived = false,
): Promise<WalletWithBalance[]> {
  const whereClause = includeArchived ? '' : 'WHERE w.is_archived = 0';
  const sql = `
    SELECT
      w.*,
      ${balanceColumn}
    FROM wallets w
    ${whereClause}
    ORDER BY w.is_archived ASC, w.name ASC
  `;
  const { results } = await db.prepare(sql).all<WalletBalanceRow>();
  return results.map((row) => ({
    ...mapWallet(row),
    balance: row.balance,
  }));
}

/**
 * Sums balances across ALL wallets (including archived wallets with remaining balance),
 * per docs/plan.md §5.4.
 */
export async function calculateTotalAssets(db: D1Database): Promise<number> {
  const allWallets = await listWalletsWithBalances(db, true);
  return allWallets.reduce((sum, w) => sum + w.balance, 0);
}

export async function findWalletById(db: D1Database, id: string): Promise<Wallet | null> {
  const row = await db
    .prepare('SELECT * FROM wallets WHERE id = ?')
    .bind(id)
    .first<WalletRow>();
  return row ? mapWallet(row) : null;
}

export async function findWalletByName(
  db: D1Database,
  query: string,
  includeArchived = false,
): Promise<Wallet | null> {
  const target = normalizeVietnamese(query);
  if (!target) return null;
  const wallets = await listWallets(db, includeArchived);
  return (
    wallets.find((w) => normalizeVietnamese(w.name) === target) ??
    wallets.find((w) => normalizeVietnamese(w.name).includes(target)) ??
    null
  );
}

export interface CreateWalletInput {
  name: string;
  type: WalletType | string;
  openingBalance: number;
  openedOn: string;
}

export async function createWallet(db: D1Database, input: CreateWalletInput): Promise<Wallet> {
  const name = assertNonEmptyString(input.name, 'Tên ví');
  const type = assertWalletType(input.type);
  const openingBalance = assertSafeInteger(input.openingBalance, 'Số dư ban đầu');
  const openedOn = assertCalendarDate(input.openedOn, 'Ngày mở ví');

  const existing = await findWalletByName(db, name, true);
  if (existing && normalizeVietnamese(existing.name) === normalizeVietnamese(name)) {
    throw new AppError('CONFLICT', `Ví "${name}" đã tồn tại.`);
  }

  const now = nowIso();
  const id = newId();

  await db
    .prepare(
      `INSERT INTO wallets (id, name, type, opening_balance, opened_on, is_archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
    )
    .bind(id, name, type, openingBalance, openedOn, now, now)
    .run();

  return {
    id,
    name,
    type,
    openingBalance,
    openedOn,
    isArchived: false,
    createdAt: now,
    updatedAt: now,
  };
}

export interface UpdateWalletPatch {
  name?: string;
  type?: WalletType | string;
  openingBalance?: number;
}

export async function updateWallet(
  db: D1Database,
  id: string,
  patch: UpdateWalletPatch,
): Promise<Wallet> {
  const existing = await findWalletById(db, id);
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Không tìm thấy ví.');
  }

  const name =
    patch.name !== undefined
      ? assertNonEmptyString(patch.name, 'Tên ví')
      : existing.name;
  const type =
    patch.type !== undefined ? assertWalletType(patch.type) : existing.type;
  const openingBalance =
    patch.openingBalance !== undefined
      ? assertSafeInteger(patch.openingBalance, 'Số dư ban đầu')
      : existing.openingBalance;

  const allWallets = await listWallets(db, true);
  const duplicate = allWallets.find(
    (w) =>
      w.id !== id &&
      normalizeVietnamese(w.name) === normalizeVietnamese(name),
  );
  if (duplicate) {
    throw new AppError('CONFLICT', `Ví "${name}" đã tồn tại.`);
  }

  const now = nowIso();
  await db
    .prepare(
      `UPDATE wallets
       SET name = ?, type = ?, opening_balance = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(name, type, openingBalance, now, id)
    .run();

  return {
    ...existing,
    name,
    type,
    openingBalance,
    updatedAt: now,
  };
}

export async function archiveWallet(db: D1Database, id: string): Promise<Wallet> {
  const allWallets = await listWalletsWithBalances(db, true);
  const wallet = allWallets.find((w) => w.id === id);
  if (!wallet) {
    throw new AppError('NOT_FOUND', 'Không tìm thấy ví.');
  }
  if (wallet.balance !== 0) {
    throw new AppError('VALIDATION_ERROR', 'Không thể lưu trữ ví đang có số dư khác 0.');
  }
  const now = nowIso();
  await db
    .prepare('UPDATE wallets SET is_archived = 1, updated_at = ? WHERE id = ?')
    .bind(now, id)
    .run();

  return { ...wallet, isArchived: true, updatedAt: now };
}

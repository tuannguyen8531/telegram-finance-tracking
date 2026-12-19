import { FALLBACK_CATEGORY_KEYWORD } from '../config';
import { AppError } from '../errors';
import type { DebtDetail, DebtDirection, DebtStatus, Transaction } from '../types';
import { deterministicUuid, newId } from '../utils/crypto';
import { isValidCalendarDate, nowIso } from '../utils/datetime';
import { transactionTypes, normalizeVietnamese } from '../utils/format';
import { assertNonEmptyString, assertPositiveSafeInteger } from '../utils/validation';
import { listCategories } from './categories';
import { createTransactionsBatch } from './transactions';
import { findWalletById } from './wallets';

interface DebtRow {
  id: string;
  direction: DebtDirection;
  person: string;
  amount: number;
  wallet_id: string;
  note: string;
  due_date: string | null;
  status: DebtStatus;
  settled_at: string | null;
  settled_tx_id: string | null;
  created_at: string;
  updated_at: string;
  wallet_name: string;
}

function mapDebtRow(row: DebtRow): DebtDetail {
  return {
    id: row.id,
    direction: row.direction,
    person: row.person,
    amount: row.amount,
    walletId: row.wallet_id,
    note: row.note,
    dueDate: row.due_date ?? '',
    status: row.status,
    settledAt: row.settled_at ?? '',
    settledTxId: row.settled_tx_id ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    walletName: row.wallet_name,
  };
}

export function parseDebtDirection(raw: string): DebtDirection {
  const norm = normalizeVietnamese(raw);
  if (norm === 'lent' || norm === 'cho vay' || norm === 'ung' || norm === 'ung truoc') {
    return 'LENT';
  }
  if (norm === 'borrowed' || norm === 'vay' || norm === 'no' || norm === 'muon') {
    return 'BORROWED';
  }
  throw new AppError(
    'VALIDATION_ERROR',
    'Loại khoản nợ phải là LENT (cho vay/ứng) hoặc BORROWED (đi vay).',
  );
}

export interface CreateDebtInput {
  direction: string;
  person: string;
  amount: number;
  walletId: string;
  note?: string;
  dueDate?: string;
}

export async function createDebt(db: D1Database, input: CreateDebtInput): Promise<DebtDetail> {
  const direction = parseDebtDirection(input.direction);
  const person = assertNonEmptyString(input.person, 'Tên người vay/cho vay');
  const amount = assertPositiveSafeInteger(input.amount, 'Số tiền');

  const wallet = await findWalletById(db, input.walletId);
  if (!wallet || wallet.isArchived) {
    throw new AppError('NOT_FOUND', 'Ví không tồn tại hoặc đã lưu trữ.');
  }

  let dueDate: string | null = null;
  if (input.dueDate && input.dueDate.trim()) {
    const d = input.dueDate.trim();
    if (!isValidCalendarDate(d)) {
      throw new AppError('VALIDATION_ERROR', `Ngày hẹn trả không hợp lệ: "${d}".`);
    }
    dueDate = d;
  }

  const id = newId();
  const now = nowIso();
  const note = (input.note ?? '').trim();

  await db
    .prepare(
      `INSERT INTO debts (
        id, direction, person, amount, wallet_id, note, due_date, status,
        settled_at, settled_tx_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', NULL, NULL, ?, ?)`,
    )
    .bind(id, direction, person, amount, wallet.id, note, dueDate, now, now)
    .run();

  return {
    id,
    direction,
    person,
    amount,
    walletId: wallet.id,
    note,
    dueDate: dueDate ?? '',
    status: 'OPEN',
    settledAt: '',
    settledTxId: '',
    createdAt: now,
    updatedAt: now,
    walletName: wallet.name,
  };
}

// NULL means no open debts. A zero net still represents outstanding loans.
export function openDebtNet(db: D1Database) {
  return db.prepare(`SELECT SUM(CASE WHEN direction = 'LENT' THEN amount ELSE -amount END) AS net
    FROM debts WHERE status = 'OPEN'`).first<number>('net');
}

export async function listDebts(
  db: D1Database,
  includeSettled = false,
): Promise<DebtDetail[]> {
  const where = includeSettled ? '' : "WHERE d.status = 'OPEN'";
  const { results } = await db
    .prepare(
      `SELECT d.*, w.name AS wallet_name
       FROM debts d
       JOIN wallets w ON w.id = d.wallet_id
       ${where}
       ORDER BY CASE WHEN d.status = 'OPEN' THEN 0 ELSE 1 END, d.created_at DESC`,
    )
    .all<DebtRow>();
  return results.map(mapDebtRow);
}

export async function findDebtById(db: D1Database, id: string): Promise<DebtDetail | null> {
  const row = await db
    .prepare(
      `SELECT d.*, w.name AS wallet_name
       FROM debts d
       JOIN wallets w ON w.id = d.wallet_id
       WHERE d.id = ?`,
    )
    .bind(id)
    .first<DebtRow>();
  return row ? mapDebtRow(row) : null;
}

export async function findDebtByShortId(
  db: D1Database,
  prefix: string,
): Promise<DebtDetail | null> {
  const cleaned = prefix.trim().toLowerCase();
  if (cleaned.length < 4) {
    throw new AppError('VALIDATION_ERROR', 'Mã ngắn khoản vay cần ít nhất 4 ký tự.');
  }

  const { results } = await db
    .prepare(
      `SELECT d.*, w.name AS wallet_name
       FROM debts d
       JOIN wallets w ON w.id = d.wallet_id
       WHERE lower(d.id) LIKE ?
       LIMIT 2`,
    )
    .bind(`${cleaned}%`)
    .all<DebtRow>();

  if (results.length === 0) return null;
  if (results.length > 1) {
    throw new AppError('VALIDATION_ERROR', 'Mã ngắn khớp nhiều khoản vay, vui lòng nhập dài hơn.');
  }
  return results[0] ? mapDebtRow(results[0]) : null;
}

export interface SettleDebtOptions {
  recordTransaction?: boolean;
}

export async function settleDebt(
  db: D1Database,
  id: string,
  today: string,
  options: SettleDebtOptions = {},
): Promise<{ debt: DebtDetail; transaction: Transaction | null }> {
  const debt = await findDebtById(db, id);
  if (!debt) {
    throw new AppError('NOT_FOUND', 'Không tìm thấy khoản vay.');
  }
  if (debt.status === 'SETTLED') {
    throw new AppError('CONFLICT', 'Khoản này đã được đánh dấu hoàn tất trước đó.');
  }

  const now = nowIso();
  if (!options.recordTransaction) {
    const res = await db
      .prepare(
        `UPDATE debts
         SET status = 'SETTLED', settled_at = ?, settled_tx_id = NULL, updated_at = ?
         WHERE id = ? AND status = 'OPEN'`,
      )
      .bind(now, now, debt.id)
      .run();
    if ((res.meta?.changes ?? 0) === 0) {
      throw new AppError('CONFLICT', 'Khoản này đã được đánh dấu hoàn tất trước đó.');
    }
    return {
      debt: {
        ...debt,
        status: 'SETTLED',
        settledAt: now,
        settledTxId: '',
        updatedAt: now,
      },
      transaction: null,
    };
  }

  const txType = debt.direction === 'LENT' ? 'INCOME' : 'EXPENSE';
  const categories = await listCategories(db, { type: txType });
  const fallbackCat =
    categories.find((c) => normalizeVietnamese(c.name).includes(FALLBACK_CATEGORY_KEYWORD)) ??
    categories[0];

  if (!fallbackCat) {
    throw new AppError('STORAGE_ERROR', `Không tìm thấy danh mục ${transactionTypes[txType]} để ghi giao dịch tất toán.`);
  }

  const txNote =
    debt.direction === 'LENT'
      ? `Thu hồi khoản cho ${debt.person} vay${debt.note ? ` (${debt.note})` : ''}`
      : `Trả nợ ${debt.person}${debt.note ? ` (${debt.note})` : ''}`;

  const txId = await deterministicUuid(`debt-settle:${debt.id}`);
  const [transaction] = await createTransactionsBatch(
    db,
    [
      {
        id: txId,
        date: today,
        type: txType,
        amount: debt.amount,
        walletId: debt.walletId,
        categoryId: fallbackCat.id,
        note: txNote,
      },
    ],
    today,
    {
      existsSql: "SELECT 1 FROM debts WHERE id = ? AND status = 'OPEN'",
      bindings: [debt.id],
      write: db.prepare(`UPDATE debts
        SET status = 'SETTLED', settled_at = ?, settled_tx_id = ?, updated_at = ?
        WHERE id = ? AND status = 'OPEN'`).bind(now, txId, now, debt.id),
    },
  );

  return {
    debt: {
      ...debt,
      status: 'SETTLED',
      settledAt: now,
      settledTxId: transaction!.id,
      updatedAt: now,
    },
    transaction: transaction!,
  };
}

export async function deleteDebt(db: D1Database, id: string): Promise<void> {
  const res = await db.prepare('DELETE FROM debts WHERE id = ?').bind(id).run();
  if ((res.meta?.changes ?? 0) === 0) {
    throw new AppError('NOT_FOUND', 'Không tìm thấy khoản vay.');
  }
}

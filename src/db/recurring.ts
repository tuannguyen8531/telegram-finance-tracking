import { transactionTypes } from '../utils/format';
import { AppError } from '../errors';
import type { RecurringRuleDetail, Transaction, TransactionType } from '../types';
import { deterministicUuid, newId } from '../utils/crypto';
import { isValidCalendarDate, nowIso } from '../utils/datetime';
import {
  assertNonEmptyString,
  assertPositiveSafeInteger,
  assertTransactionType,
} from '../utils/validation';
import { findCategoryById, listCategories } from './categories';
import { mapTransaction, type TransactionRow, validateTransactionInput } from './transactions';
import { findWalletById, listWallets } from './wallets';

interface RecurringRuleRow {
  id: string;
  name: string;
  type: TransactionType;
  amount: number;
  wallet_id: string;
  to_wallet_id: string | null;
  category_id: string | null;
  day_of_month: number;
  note: string;
  is_active: number;
  last_run_month: string | null;
  created_at: string;
  updated_at: string;
  wallet_name: string;
  to_wallet_name: string | null;
  category_name: string | null;
}

function mapRuleRow(row: RecurringRuleRow): RecurringRuleDetail {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    amount: row.amount,
    walletId: row.wallet_id,
    toWalletId: row.to_wallet_id ?? '',
    categoryId: row.category_id ?? '',
    dayOfMonth: row.day_of_month,
    note: row.note,
    isActive: row.is_active === 1,
    lastRunMonth: row.last_run_month ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    walletName: row.wallet_name,
    toWalletName: row.to_wallet_name ?? '',
    categoryName: row.category_name ?? '',
  };
}

/**
 * Clamps a rule's day-of-month (1..31) to the actual last day of the target month.
 */
export function effectiveDayOfMonth(dayOfMonth: number, year: number, month1To12: number): number {
  const daysInMonth = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  return Math.min(Math.max(1, dayOfMonth), daysInMonth);
}

export interface CreateRecurringRuleInput {
  name: string;
  type: string;
  amount: number;
  walletId: string;
  toWalletId?: string;
  categoryId?: string;
  dayOfMonth: number;
  note?: string;
}

export async function createRecurringRule(
  db: D1Database,
  input: CreateRecurringRuleInput,
): Promise<RecurringRuleDetail> {
  const name = assertNonEmptyString(input.name, 'Tên giao dịch định kỳ');
  const type = assertTransactionType(input.type);
  const amount = assertPositiveSafeInteger(input.amount, 'Số tiền');

  if (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth < 1 || input.dayOfMonth > 31) {
    throw new AppError('VALIDATION_ERROR', 'Ngày trong tháng phải là số nguyên từ 1 đến 31.');
  }

  const wallet = await findWalletById(db, input.walletId);
  if (!wallet || wallet.isArchived) {
    throw new AppError('NOT_FOUND', 'Ví nguồn không tồn tại hoặc đã lưu trữ.');
  }

  let toWalletId: string | null = null;
  let toWalletName = '';
  let categoryId: string | null = null;
  let categoryName = '';

  if (type === 'TRANSFER') {
    if (!input.toWalletId) {
      throw new AppError('VALIDATION_ERROR', 'Chuyển ví định kỳ cần có ví đích.');
    }
    if (input.toWalletId === wallet.id) {
      throw new AppError('VALIDATION_ERROR', 'Ví nguồn và ví đích không được trùng nhau.');
    }
    const toWallet = await findWalletById(db, input.toWalletId);
    if (!toWallet || toWallet.isArchived) {
      throw new AppError('NOT_FOUND', 'Ví đích không tồn tại hoặc đã lưu trữ.');
    }
    toWalletId = toWallet.id;
    toWalletName = toWallet.name;
  } else {
    if (!input.categoryId) {
      throw new AppError('VALIDATION_ERROR', 'Giao dịch định kỳ thu/chi cần có danh mục.');
    }
    const cat = await findCategoryById(db, input.categoryId);
    if (!cat || cat.isArchived) {
      throw new AppError('NOT_FOUND', 'Danh mục không tồn tại hoặc đã lưu trữ.');
    }
    if (cat.type !== type) {
      throw new AppError('VALIDATION_ERROR', `Danh mục "${cat.name}" không khớp loại ${transactionTypes[type]}.`);
    }
    categoryId = cat.id;
    categoryName = cat.name;
  }

  const id = newId();
  const now = nowIso();
  const note = (input.note ?? name).trim();

  await db
    .prepare(
      `INSERT INTO recurring_rules (
        id, name, type, amount, wallet_id, to_wallet_id, category_id,
        day_of_month, note, is_active, last_run_month, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
    )
    .bind(
      id,
      name,
      type,
      amount,
      wallet.id,
      toWalletId,
      categoryId,
      input.dayOfMonth,
      note,
      now,
      now,
    )
    .run();

  return {
    id,
    name,
    type,
    amount,
    walletId: wallet.id,
    toWalletId: toWalletId ?? '',
    categoryId: categoryId ?? '',
    dayOfMonth: input.dayOfMonth,
    note,
    isActive: true,
    lastRunMonth: '',
    createdAt: now,
    updatedAt: now,
    walletName: wallet.name,
    toWalletName,
    categoryName,
  };
}

export async function listRecurringRules(
  db: D1Database,
  onlyActive = false,
): Promise<RecurringRuleDetail[]> {
  const where = onlyActive ? 'WHERE r.is_active = 1' : '';
  const { results } = await db
    .prepare(
      `SELECT r.*,
              w.name AS wallet_name,
              tw.name AS to_wallet_name,
              c.name AS category_name
       FROM recurring_rules r
       JOIN wallets w ON w.id = r.wallet_id
       LEFT JOIN wallets tw ON tw.id = r.to_wallet_id
       LEFT JOIN categories c ON c.id = r.category_id
       ${where}
       ORDER BY r.is_active DESC, r.day_of_month ASC, r.name ASC`,
    )
    .all<RecurringRuleRow>();
  return results.map(mapRuleRow);
}

export async function findRecurringRuleByShortId(
  db: D1Database,
  prefix: string,
): Promise<RecurringRuleDetail | null> {
  const cleaned = prefix.trim().toLowerCase();
  if (cleaned.length < 4) {
    throw new AppError('VALIDATION_ERROR', 'Mã ngắn giao dịch định kỳ cần ít nhất 4 ký tự.');
  }

  const { results } = await db
    .prepare(
      `SELECT r.*,
              w.name AS wallet_name,
              tw.name AS to_wallet_name,
              c.name AS category_name
       FROM recurring_rules r
       JOIN wallets w ON w.id = r.wallet_id
       LEFT JOIN wallets tw ON tw.id = r.to_wallet_id
       LEFT JOIN categories c ON c.id = r.category_id
       WHERE lower(r.id) LIKE ?
       LIMIT 2`,
    )
    .bind(`${cleaned}%`)
    .all<RecurringRuleRow>();

  if (results.length === 0) return null;
  if (results.length > 1) {
    throw new AppError('VALIDATION_ERROR', 'Mã ngắn khớp nhiều giao dịch định kỳ, vui lòng nhập dài hơn.');
  }
  return results[0] ? mapRuleRow(results[0]) : null;
}

export async function setRecurringRuleActive(
  db: D1Database,
  id: string,
  isActive: boolean,
): Promise<void> {
  const res = await db
    .prepare('UPDATE recurring_rules SET is_active = ?, updated_at = ? WHERE id = ?')
    .bind(isActive ? 1 : 0, nowIso(), id)
    .run();
  if ((res.meta?.changes ?? 0) === 0) {
    throw new AppError('NOT_FOUND', 'Không tìm thấy giao dịch định kỳ.');
  }
}

export async function deleteRecurringRule(db: D1Database, id: string): Promise<void> {
  const res = await db
    .prepare('DELETE FROM recurring_rules WHERE id = ?')
    .bind(id)
    .run();
  if ((res.meta?.changes ?? 0) === 0) {
    throw new AppError('NOT_FOUND', 'Không tìm thấy giao dịch định kỳ.');
  }
}

export interface ProcessRecurringResult {
  created: Array<{ rule: RecurringRuleDetail; transaction: Transaction }>;
  skipped: Array<{ rule: RecurringRuleDetail; reason: string }>;
}

/**
 * Executes all active monthly recurring rules that are due on or before `today`
 * and have not yet run in `today`'s month (idempotent per month).
 */
export async function processDueRecurringRules(
  db: D1Database,
  today: string,
): Promise<ProcessRecurringResult> {
  if (!isValidCalendarDate(today)) {
    throw new AppError('VALIDATION_ERROR', `Ngày không hợp lệ: ${today}`);
  }

  const currentMonth = today.slice(0, 7);
  const year = Number(today.slice(0, 4));
  const monthNum = Number(today.slice(5, 7));
  const dayNum = Number(today.slice(8, 10));

  const activeRules = await listRecurringRules(db, true);
  const created: ProcessRecurringResult['created'] = [];
  const skipped: ProcessRecurringResult['skipped'] = [];

  const due = activeRules.filter(rule =>
    rule.lastRunMonth < currentMonth && dayNum >= effectiveDayOfMonth(rule.dayOfMonth, year, monthNum));
  if (!due.length) return { created, skipped };

  const [wallets, categories] = await Promise.all([listWallets(db), listCategories(db)]);
  const walletMap = new Map(wallets.map(w => [w.id, w]));
  const categoryMap = new Map(categories.map(c => [c.id, c]));
  const byTx = new Map<string, RecurringRuleDetail>();
  const candidates = [];
  for (const rule of due) {
    const day = effectiveDayOfMonth(rule.dayOfMonth, year, monthNum);
    const date = `${currentMonth}-${String(day).padStart(2, '0')}`;
    const id = await deterministicUuid(`recurring:${rule.id}:${currentMonth}`);
    try {
      validateTransactionInput({ ...rule, id, date }, walletMap, categoryMap, today);
      candidates.push({ id, date, ruleId: rule.id });
      byTx.set(id, rule);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      skipped.push({ rule, reason: err.message });
    }
  }
  if (!candidates.length) return { created, skipped };

  // Recheck eligibility under the batch lock. Existing IDs (even soft-deleted)
  // repair a missing month marker but never generate another notification.
  const payload = JSON.stringify(candidates);
  const now = nowIso();
  const eligible = 'is_active = 1 AND (last_run_month IS NULL OR last_run_month < ?)';
  const insert = db.prepare(`
    INSERT INTO transactions
      (id, date, type, amount, wallet_id, to_wallet_id, category_id, note, created_at, updated_at)
    SELECT json_extract(j.value, '$.id'), json_extract(j.value, '$.date'), r.type, r.amount,
           r.wallet_id, r.to_wallet_id, r.category_id, COALESCE(NULLIF(r.note, ''), r.name), ?, ?
    FROM json_each(?) j JOIN recurring_rules r ON r.id = json_extract(j.value, '$.ruleId')
    WHERE ${eligible}
    ON CONFLICT(id) DO NOTHING RETURNING *
  `).bind(now, now, payload, currentMonth);
  const mark = db.prepare(`
    UPDATE recurring_rules SET last_run_month = ?, updated_at = ?
    WHERE ${eligible} AND id IN (SELECT json_extract(value, '$.ruleId') FROM json_each(?))
  `).bind(currentMonth, now, currentMonth, payload);

  try {
    const [inserted] = await db.batch<TransactionRow>([insert, mark]);
    for (const row of inserted!.results) {
      created.push({ rule: byTx.get(row.id)!, transaction: mapTransaction(row) });
    }
  } catch {
    for (const candidate of candidates) {
      skipped.push({ rule: byTx.get(candidate.id)!, reason: 'Không thể xác minh kết quả ghi lịch. Vui lòng kiểm tra lại.' });
    }
  }
  return { created, skipped };
}

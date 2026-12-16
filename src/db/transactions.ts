import { AppError } from '../errors';
import type { Category, Transaction, TransactionDetail, TransactionType, Wallet } from '../types';
import { newId } from '../utils/crypto';
import { nowIso, shiftDays, todayInTimezone } from '../utils/datetime';
import {
  assertCalendarDate,
  assertMonth,
  assertPositiveSafeInteger,
  assertTransactionType,
} from '../utils/validation';
import { listCategories } from './categories';
import { getTimezone } from './settings';
import { listWallets } from './wallets';

export interface TransactionRow {
  id: string;
  date: string;
  type: TransactionType;
  amount: number;
  wallet_id: string;
  to_wallet_id: string | null;
  category_id: string | null;
  note: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  revision: number;
}

interface TransactionDetailRow extends TransactionRow {
  wallet_name: string | null;
  to_wallet_name: string | null;
  category_name: string | null;
}

export function mapTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    date: row.date,
    type: row.type,
    amount: row.amount,
    walletId: row.wallet_id,
    toWalletId: row.to_wallet_id ?? '',
    categoryId: row.category_id ?? '',
    note: row.note ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? '',
    revision: row.revision,
  };
}

function mapTransactionDetail(row: TransactionDetailRow): TransactionDetail {
  return {
    ...mapTransaction(row),
    walletName: row.wallet_name ?? '',
    toWalletName: row.to_wallet_name ?? '',
    categoryName: row.category_name ?? '',
  };
}

export interface CreateTransactionInput {
  id?: string;
  date: string;
  type: TransactionType | string;
  amount: number;
  walletId: string;
  toWalletId?: string;
  categoryId?: string;
  note?: string;
}

interface ValidatedTransactionPayload {
  id: string;
  date: string;
  type: TransactionType;
  amount: number;
  walletId: string;
  toWalletId: string | null;
  categoryId: string | null;
  note: string;
}

export function validateTransactionInput(
  input: CreateTransactionInput,
  walletMap: Map<string, Wallet>,
  categoryMap: Map<string, Category>,
  effectiveToday: string,
  options?: { allowArchivedWalletId?: string; allowArchivedToWalletId?: string; allowArchivedCategoryId?: string },
): ValidatedTransactionPayload {
  const date = assertCalendarDate(input.date, 'Ngày giao dịch');
  if (date > effectiveToday) {
    throw new AppError('VALIDATION_ERROR', 'Không được nhập ngày giao dịch trong tương lai.');
  }

  const type = assertTransactionType(input.type);
  const amount = assertPositiveSafeInteger(input.amount, 'Số tiền');
  const note = (input.note ?? '').trim();

  const wallet = walletMap.get(input.walletId);
  if (
    !wallet ||
    (wallet.isArchived && options?.allowArchivedWalletId !== wallet.id)
  ) {
    throw new AppError('VALIDATION_ERROR', 'Ví nguồn không tồn tại hoặc đã lưu trữ.');
  }
  if (date < wallet.openedOn) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Ngày giao dịch (${date}) không được trước ngày mở ví "${wallet.name}" (${wallet.openedOn}).`,
    );
  }

  let toWalletId: string | null = null;
  let categoryId: string | null = null;

  if (type === 'TRANSFER') {
    if (!input.toWalletId) {
      throw new AppError('VALIDATION_ERROR', 'Giao dịch chuyển ví cần chọn ví đích.');
    }
    if (input.toWalletId === input.walletId) {
      throw new AppError('VALIDATION_ERROR', 'Ví nguồn và ví đích không được trùng nhau.');
    }
    const toWallet = walletMap.get(input.toWalletId);
    if (
      !toWallet ||
      (toWallet.isArchived && options?.allowArchivedToWalletId !== toWallet.id)
    ) {
      throw new AppError('VALIDATION_ERROR', 'Ví đích không tồn tại hoặc đã lưu trữ.');
    }
    if (date < toWallet.openedOn) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Ngày giao dịch (${date}) không được trước ngày mở ví "${toWallet.name}" (${toWallet.openedOn}).`,
      );
    }
    toWalletId = toWallet.id;
  } else {
    if (!input.categoryId) {
      throw new AppError('VALIDATION_ERROR', 'Giao dịch thu/chi cần có danh mục.');
    }
    const category = categoryMap.get(input.categoryId);
    if (
      !category ||
      (category.isArchived && options?.allowArchivedCategoryId !== category.id)
    ) {
      throw new AppError('VALIDATION_ERROR', 'Danh mục không tồn tại hoặc đã lưu trữ.');
    }
    if (category.type !== type) {
      throw new AppError('VALIDATION_ERROR', 'Loại danh mục không khớp với loại giao dịch.');
    }
    categoryId = category.id;
  }

  return {
    id: input.id?.trim() || newId(),
    date,
    type,
    amount,
    walletId: wallet.id,
    toWalletId,
    categoryId,
    note,
  };
}

async function resolveToday(db: D1Database, today?: string): Promise<string> {
  if (today) {
    return assertCalendarDate(today, 'Ngày hiện tại');
  }
  const tz = await getTimezone(db);
  return todayInTimezone(tz);
}

export async function createTransaction(
  db: D1Database,
  input: CreateTransactionInput,
  today?: string,
): Promise<Transaction> {
  const [created] = await createTransactionsBatch(db, [input], today);
  return created!;
}

/**
 * Validates all items up front and executes an atomic D1 batch insert (max 100 items).
 * Enforces idempotency on input.id (including soft-deleted rows) per docs/plan.md §5.7 & Phase 10.
 */
export async function createTransactionsBatch(
  db: D1Database,
  inputs: CreateTransactionInput[],
  today?: string,
  // Only static SQL from callers. Both statements run under the same D1 batch lock.
  transition?: {
    existsSql: string;
    bindings: string[];
    write: D1PreparedStatement;
  },
): Promise<Transaction[]> {
  if (inputs.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Danh sách giao dịch không được trống.');
  }
  if (inputs.length > 100) {
    throw new AppError('VALIDATION_ERROR', 'Mỗi lần chỉ được lưu tối đa 100 giao dịch.');
  }

  const [wallets, categories, effectiveToday] = await Promise.all([
    listWallets(db, true),
    listCategories(db, { includeArchived: true }),
    resolveToday(db, today),
  ]);

  const walletMap = new Map(wallets.map((w) => [w.id, w]));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const seenIds = new Set<string>();
  const validated: ValidatedTransactionPayload[] = [];

  for (const input of inputs) {
    const item = validateTransactionInput(input, walletMap, categoryMap, effectiveToday);
    if (seenIds.has(item.id)) {
      throw new AppError('DUPLICATE_REQUEST', 'Phát hiện mã giao dịch trùng lặp trong cùng đợt.');
    }
    seenIds.add(item.id);
    validated.push(item);
  }

  const explicitIds = inputs
    .map((item) => item.id?.trim())
    .filter((id): id is string => Boolean(id));

  if (explicitIds.length > 0) {
    const placeholders = explicitIds.map(() => '?').join(', ');
    const existing = await db
      .prepare(`SELECT id FROM transactions WHERE id IN (${placeholders}) LIMIT 1`)
      .bind(...explicitIds)
      .first<{ id: string }>();
    if (existing) {
      throw new AppError('DUPLICATE_REQUEST', 'Giao dịch này đã được ghi nhận trước đó.');
    }
  }

  const now = nowIso();
  // One insert for the whole draft (up to 100 rows), including the state check.
  const insert = db.prepare(`
    INSERT INTO transactions
      (id, date, type, amount, wallet_id, to_wallet_id, category_id, note, created_at, updated_at)
    SELECT json_extract(value, '$.id'), json_extract(value, '$.date'),
           json_extract(value, '$.type'), json_extract(value, '$.amount'),
           json_extract(value, '$.walletId'), json_extract(value, '$.toWalletId'),
           json_extract(value, '$.categoryId'), json_extract(value, '$.note'), ?, ?
    FROM json_each(?)
    ${transition ? `WHERE EXISTS (${transition.existsSql})` : ''}
  `).bind(now, now, JSON.stringify(validated), ...(transition?.bindings ?? []));

  const [result] = await db.batch(transition ? [insert, transition.write] : [insert]);
  if (!result?.meta.changes) {
    throw new AppError('CONFLICT', 'Yêu cầu đã thay đổi hoặc đã được xử lý.');
  }

  return validated.map((item) => ({
    id: item.id,
    date: item.date,
    type: item.type,
    amount: item.amount,
    walletId: item.walletId,
    toWalletId: item.toWalletId ?? '',
    categoryId: item.categoryId ?? '',
    note: item.note,
    createdAt: now,
    updatedAt: now,
    deletedAt: '',
    revision: 1,
  }));
}

export interface UpdateTransactionPatch {
  date?: string;
  type?: TransactionType | string;
  amount?: number;
  walletId?: string;
  toWalletId?: string;
  categoryId?: string;
  note?: string;
  expectedRevision: number;
}

export async function updateTransaction(
  db: D1Database,
  id: string,
  patch: UpdateTransactionPatch,
  today?: string,
): Promise<TransactionDetail> {
  const expectedRevision = assertPositiveSafeInteger(patch.expectedRevision, 'Revision');

  const existing = await findTransactionById(db, id);
  if (!existing || existing.deletedAt) {
    throw new AppError('NOT_FOUND', 'Giao dịch không tồn tại hoặc đã bị xóa.');
  }

  if (existing.revision !== expectedRevision) {
    throw new AppError('CONFLICT', 'Giao dịch vừa được cập nhật ở nơi khác, vui lòng tải lại.');
  }

  const [wallets, categories, effectiveToday] = await Promise.all([
    listWallets(db, true),
    listCategories(db, { includeArchived: true }),
    resolveToday(db, today),
  ]);

  const walletMap = new Map(wallets.map((w) => [w.id, w]));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const nextType = patch.type !== undefined ? assertTransactionType(patch.type) : existing.type;

  const merged: CreateTransactionInput = {
    id: existing.id,
    date: patch.date ?? existing.date,
    type: nextType,
    amount: patch.amount ?? existing.amount,
    walletId: patch.walletId ?? existing.walletId,
    toWalletId:
      nextType === 'TRANSFER'
        ? patch.toWalletId ?? (existing.toWalletId || undefined)
        : undefined,
    categoryId:
      nextType === 'TRANSFER'
        ? undefined
        : patch.categoryId ?? (existing.categoryId || undefined),
    note: patch.note ?? existing.note,
  };

  const validated = validateTransactionInput(merged, walletMap, categoryMap, effectiveToday, {
    allowArchivedWalletId: existing.walletId,
    allowArchivedToWalletId: existing.toWalletId || undefined,
    allowArchivedCategoryId: existing.categoryId || undefined,
  });

  const now = nowIso();
  const result = await db
    .prepare(
      `UPDATE transactions
       SET date = ?, type = ?, amount = ?, wallet_id = ?, to_wallet_id = ?, category_id = ?, note = ?,
           updated_at = ?, revision = revision + 1
       WHERE id = ? AND deleted_at IS NULL AND revision = ?`,
    )
    .bind(
      validated.date,
      validated.type,
      validated.amount,
      validated.walletId,
      validated.toWalletId,
      validated.categoryId,
      validated.note,
      now,
      id,
      expectedRevision,
    )
    .run();

  if ((result.meta?.changes ?? 0) === 0) {
    throw new AppError('CONFLICT', 'Giao dịch vừa được cập nhật, vui lòng thử lại.');
  }

  const updated = await findTransactionById(db, id);
  if (!updated) {
    throw new AppError('STORAGE_ERROR', 'Không thể đọc lại giao dịch sau khi cập nhật.');
  }
  return updated;
}

export async function restoreTransaction(
  db: D1Database,
  id: string,
): Promise<TransactionDetail> {
  const now = nowIso();
  const result = await db
    .prepare(
      `UPDATE transactions
       SET deleted_at = NULL, updated_at = ?, revision = revision + 1
       WHERE id = ? AND deleted_at IS NOT NULL`,
    )
    .bind(now, id)
    .run();

  if ((result.meta?.changes ?? 0) === 0) {
    throw new AppError('NOT_FOUND', 'Giao dịch không tồn tại hoặc chưa bị xóa.');
  }

  const restored = await findTransactionById(db, id);
  if (!restored) {
    throw new AppError('STORAGE_ERROR', 'Không thể đọc lại giao dịch sau khi khôi phục.');
  }
  return restored;
}

export interface ListTransactionsFilter {
  date?: string;
  month?: string;
  fromDate?: string;
  toDate?: string;
  walletId?: string;
  categoryId?: string;
  type?: TransactionType;
  search?: string;
  limit?: number;
  offset?: number;
  includeDeleted?: boolean;
}

export async function listTransactions(
  db: D1Database,
  filter?: ListTransactionsFilter,
): Promise<TransactionDetail[]> {
  return (await queryTransactions(db, filter)).map(mapTransactionDetail);
}

// A signed rowid identifies the boundary. Negative means read newer rows in reverse.
// The rowid stays internal to navigation and never replaces a transaction's public ID.
export async function listTransactionPage(db: D1Database, filter: ListTransactionsFilter, cursor: number) {
  const rows = await queryTransactions(db, filter, cursor);
  return rows.map(row => ({ ...mapTransactionDetail(row), cursor: row.page_cursor }));
}

export interface FilteredTransactionsSummary {
  totalIncome: number;
  totalExpense: number;
  net: number;
  count: number;
}

function buildTransactionWhere(filter?: ListTransactionsFilter): {
  conditions: string[];
  bindings: unknown[];
} {
  const conditions: string[] = [];
  const bindings: unknown[] = [];

  if (!filter?.includeDeleted) {
    conditions.push('t.deleted_at IS NULL');
  }
  if (filter?.date) {
    assertCalendarDate(filter.date, 'Ngày lọc');
    conditions.push('t.date = ?');
    bindings.push(filter.date);
  }
  if (filter?.month) {
    assertMonth(filter.month, 'Tháng lọc');
    conditions.push('t.date BETWEEN ? AND ?');
    bindings.push(`${filter.month}-01`, `${filter.month}-31`);
  }
  if (filter?.fromDate) {
    assertCalendarDate(filter.fromDate, 'Từ ngày');
    conditions.push('t.date >= ?');
    bindings.push(filter.fromDate);
  }
  if (filter?.toDate) {
    assertCalendarDate(filter.toDate, 'Đến ngày');
    conditions.push('t.date <= ?');
    bindings.push(filter.toDate);
  }
  if (filter?.fromDate && filter?.toDate && filter.fromDate > filter.toDate) {
    throw new AppError('VALIDATION_ERROR', 'Từ ngày không được lớn hơn đến ngày.');
  }
  if (filter?.walletId) {
    conditions.push('(t.wallet_id = ? OR t.to_wallet_id = ?)');
    bindings.push(filter.walletId, filter.walletId);
  }
  if (filter?.categoryId) {
    conditions.push('t.category_id = ?');
    bindings.push(filter.categoryId);
  }
  if (filter?.type) {
    conditions.push('t.type = ?');
    bindings.push(filter.type);
  }
  if (filter?.search && filter.search.trim().length > 0) {
    conditions.push('INSTR(lower(t.note), lower(?)) > 0');
    bindings.push(filter.search.trim());
  }

  return { conditions, bindings };
}

export async function summarizeFilteredTransactions(
  db: D1Database,
  filter?: ListTransactionsFilter,
): Promise<FilteredTransactionsSummary> {
  const { conditions, bindings } = buildTransactionWhere(filter);
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const stmt = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN t.type = 'INCOME' THEN t.amount ELSE 0 END), 0) AS total_income,
      COALESCE(SUM(CASE WHEN t.type = 'EXPENSE' THEN t.amount ELSE 0 END), 0) AS total_expense,
      COUNT(*) AS total_count
    FROM transactions t
    ${where}
  `);
  const row =
    bindings.length > 0
      ? await stmt.bind(...bindings).first<{
          total_income: number;
          total_expense: number;
          total_count: number;
        }>()
      : await stmt.first<{
          total_income: number;
          total_expense: number;
          total_count: number;
        }>();

  const totalIncome = row?.total_income ?? 0;
  const totalExpense = row?.total_expense ?? 0;
  return {
    totalIncome,
    totalExpense,
    net: totalIncome - totalExpense,
    count: row?.total_count ?? 0,
  };
}

async function queryTransactions(db: D1Database, filter?: ListTransactionsFilter, cursor?: number) {
  const { conditions, bindings } = buildTransactionWhere(filter);

  if (cursor) {
    const comparison = cursor < 0 ? '>' : '<';
    conditions.push(`(t.date, t.created_at, t.rowid) ${comparison}
      (SELECT date, created_at, rowid FROM transactions WHERE rowid = ?)`);
    bindings.push(Math.abs(cursor));
  }
  const order = cursor && cursor < 0 ? 'ASC' : 'DESC';
  const paging = cursor !== undefined;

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  let limitSql = '';
  if (filter?.limit !== undefined && filter?.offset !== undefined) {
    limitSql = 'LIMIT ? OFFSET ?';
    bindings.push(filter.limit, filter.offset);
  } else if (filter?.limit !== undefined) {
    limitSql = 'LIMIT ?';
    bindings.push(filter.limit);
  } else if (filter?.offset !== undefined) {
    limitSql = 'LIMIT -1 OFFSET ?';
    bindings.push(filter.offset);
  }

  const sql = `
    SELECT
      t.*,${paging ? ' t.rowid AS page_cursor,' : ''}
      w1.name AS wallet_name,
      w2.name AS to_wallet_name,
      c.name AS category_name
    FROM transactions t
    LEFT JOIN wallets w1 ON w1.id = t.wallet_id
    LEFT JOIN wallets w2 ON w2.id = t.to_wallet_id
    LEFT JOIN categories c ON c.id = t.category_id
    ${where}
    ORDER BY t.date ${order}, t.created_at ${order}${paging ? ', t.rowid ' + order : ''}
    ${limitSql}
  `;

  type PageRow = TransactionDetailRow & { page_cursor: number };
  const stmt = db.prepare(sql);
  const { results } =
    bindings.length > 0
      ? await stmt.bind(...bindings).all<PageRow>()
      : await stmt.all<PageRow>();

  return results;
}

export async function findTransactionById(
  db: D1Database,
  id: string,
): Promise<TransactionDetail | null> {
  const row = await db
    .prepare(
      `SELECT
         t.*,
         w1.name AS wallet_name,
         w2.name AS to_wallet_name,
         c.name AS category_name
       FROM transactions t
       LEFT JOIN wallets w1 ON w1.id = t.wallet_id
       LEFT JOIN wallets w2 ON w2.id = t.to_wallet_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.id = ?`,
    )
    .bind(id)
    .first<TransactionDetailRow>();
  return row ? mapTransactionDetail(row) : null;
}

export async function findTransactionByShortId(
  db: D1Database,
  prefix: string,
  includeDeleted = false,
): Promise<TransactionDetail | null> {
  const clean = prefix.trim().toLowerCase();
  if (clean.length < 4) return null;
  const deletedFilter = includeDeleted ? '' : 't.deleted_at IS NULL AND ';
  const { results } = await db
    .prepare(
      `SELECT
         t.*,
         w1.name AS wallet_name,
         w2.name AS to_wallet_name,
         c.name AS category_name
       FROM transactions t
       LEFT JOIN wallets w1 ON w1.id = t.wallet_id
       LEFT JOIN wallets w2 ON w2.id = t.to_wallet_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE ${deletedFilter}lower(t.id) LIKE ?
       LIMIT 2`,
    )
    .bind(`${clean}%`)
    .all<TransactionDetailRow>();

  if (results.length === 0) return null;
  if (results.length > 1) {
    throw new AppError('CONFLICT', 'Mã giao dịch bị trùng, vui lòng nhập thêm ký tự.');
  }
  const match = results[0];
  return match ? mapTransactionDetail(match) : null;
}

export async function softDeleteTransaction(
  db: D1Database,
  id: string,
  expectedRevision?: number,
): Promise<void> {
  const now = nowIso();
  const result =
    expectedRevision !== undefined
      ? await db
          .prepare(
            `UPDATE transactions
             SET deleted_at = ?, updated_at = ?, revision = revision + 1
             WHERE id = ? AND deleted_at IS NULL AND revision = ?`,
          )
          .bind(now, now, id, expectedRevision)
          .run()
      : await db
          .prepare(
            `UPDATE transactions
             SET deleted_at = ?, updated_at = ?, revision = revision + 1
             WHERE id = ? AND deleted_at IS NULL`,
          )
          .bind(now, now, id)
          .run();

  if ((result.meta?.changes ?? 0) === 0) {
    throw new AppError(
      expectedRevision !== undefined ? 'CONFLICT' : 'NOT_FOUND',
      'Giao dịch không tồn tại, đã xóa hoặc đã được cập nhật trước đó.',
    );
  }
}

export interface PeriodSummary {
  totalIncome: number;
  totalExpense: number;
  net: number;
  count: number;
  transferCount: number;
  byCategory: Array<{
    categoryId: string;
    categoryName: string;
    type: TransactionType;
    total: number;
  }>;
}

export async function getPeriodSummary(
  db: D1Database,
  filter: { date?: string; month?: string; year?: string; fromDate?: string; toDate?: string },
): Promise<PeriodSummary> {
  const conditions = ['t.deleted_at IS NULL'];
  const bindings: unknown[] = [];

  if (filter.date) {
    assertCalendarDate(filter.date, 'Ngày thống kê');
    conditions.push('t.date = ?');
    bindings.push(filter.date);
  }
  if (filter.month) {
    assertMonth(filter.month, 'Tháng thống kê');
    conditions.push('t.date BETWEEN ? AND ?');
    bindings.push(`${filter.month}-01`, `${filter.month}-31`);
  }
  if (filter.year) {
    if (!/^\d{4}$/.test(filter.year)) {
      throw new AppError('VALIDATION_ERROR', 'Năm thống kê phải đúng định dạng YYYY.');
    }
    conditions.push('substr(t.date, 1, 4) = ?');
    bindings.push(filter.year);
  }
  if (filter.fromDate) {
    assertCalendarDate(filter.fromDate, 'Từ ngày');
    conditions.push('t.date >= ?');
    bindings.push(filter.fromDate);
  }
  if (filter.toDate) {
    assertCalendarDate(filter.toDate, 'Đến ngày');
    conditions.push('t.date <= ?');
    bindings.push(filter.toDate);
  }
  if (filter.fromDate && filter.toDate && filter.fromDate > filter.toDate) {
    throw new AppError('VALIDATION_ERROR', 'Từ ngày không được lớn hơn đến ngày.');
  }

  const where = `WHERE ${conditions.join(' AND ')}`;

  const { results } = await db
    .prepare(
      `SELECT
         COALESCE(c.id, '') AS category_id,
         COALESCE(c.name, 'Khác') AS category_name,
         t.type AS type,
         SUM(t.amount) AS total,
         COUNT(*) AS cnt
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       ${where}
       GROUP BY t.type, c.id, c.name
       ORDER BY t.type ASC, total DESC`,
    )
    .bind(...bindings)
    .all<{
      category_id: string;
      category_name: string;
      type: TransactionType;
      total: number;
      cnt: number;
    }>();

  let totalIncome = 0;
  let totalExpense = 0;
  let count = 0;

  let transferCount = 0;
  const byCategory: PeriodSummary['byCategory'] = [];
  for (const row of results) {
    if (row.type === 'TRANSFER') {
      transferCount += row.cnt;
      continue;
    }
    count += row.cnt;
    if (row.type === 'INCOME') totalIncome += row.total;
    if (row.type === 'EXPENSE') totalExpense += row.total;
    byCategory.push({
      categoryId: row.category_id,
      categoryName: row.category_name,
      type: row.type,
      total: row.total,
    });
  }

  return {
    totalIncome,
    totalExpense,
    net: totalIncome - totalExpense,
    count,
    transferCount,
    byCategory,
  };
}

export interface MonthlyTrendPoint {
  month: string;
  income: number;
  expense: number;
  net: number;
  hasData: boolean;
}

function shiftMonth(yyyyMm: string, deltaMonths: number): string {
  const year = Number(yyyyMm.slice(0, 4));
  const monthIndex = Number(yyyyMm.slice(5, 7)) - 1 + deltaMonths;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = ((monthIndex % 12) + 12) % 12 + 1;
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
}

export async function getMonthlyTrend(
  db: D1Database,
  endMonth: string,
  months = 6,
): Promise<MonthlyTrendPoint[]> {
  assertMonth(endMonth, 'Tháng kết thúc');
  const count = Math.min(Math.max(1, Math.trunc(months)), 24);
  const monthKeys: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    monthKeys.push(shiftMonth(endMonth, -i));
  }
  const startMonth = monthKeys[0]!;

  const { results } = await db
    .prepare(
      `SELECT
         substr(t.date, 1, 7) AS month,
         t.type AS type,
         SUM(t.amount) AS total,
         COUNT(*) AS cnt
       FROM transactions t
       WHERE t.deleted_at IS NULL
         AND t.type IN ('INCOME', 'EXPENSE')
         AND t.date BETWEEN ? AND ?
       GROUP BY substr(t.date, 1, 7), t.type`,
    )
    .bind(`${startMonth}-01`, `${endMonth}-31`)
    .all<{ month: string; type: 'INCOME' | 'EXPENSE'; total: number; cnt: number }>();

  const byMonth = new Map<string, { income: number; expense: number; hasData: boolean }>();
  for (const key of monthKeys) {
    byMonth.set(key, { income: 0, expense: 0, hasData: false });
  }
  for (const row of results) {
    const entry = byMonth.get(row.month);
    if (!entry) continue;
    entry.hasData = true;
    if (row.type === 'INCOME') entry.income = row.total;
    if (row.type === 'EXPENSE') entry.expense = row.total;
  }

  return monthKeys.map((month) => {
    const entry = byMonth.get(month)!;
    return {
      month,
      income: entry.income,
      expense: entry.expense,
      net: entry.income - entry.expense,
      hasData: entry.hasData,
    };
  });
}

export interface DailyTrendPoint {
  date: string;
  income: number;
  expense: number;
  net: number;
  count: number;
}

export async function getDailyTrend(
  db: D1Database,
  endDate: string,
  days = 7,
): Promise<DailyTrendPoint[]> {
  assertCalendarDate(endDate, 'Ngày kết thúc');
  const count = Math.min(Math.max(1, Math.trunc(days)), 31);
  const dateKeys: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    dateKeys.push(shiftDays(endDate, -i));
  }
  const startDate = dateKeys[0]!;

  const { results } = await db
    .prepare(
      `SELECT
         t.date AS date,
         t.type AS type,
         SUM(t.amount) AS total,
         COUNT(*) AS cnt
       FROM transactions t
       WHERE t.deleted_at IS NULL
         AND t.type IN ('INCOME', 'EXPENSE')
         AND t.date BETWEEN ? AND ?
       GROUP BY t.date, t.type`,
    )
    .bind(startDate, endDate)
    .all<{ date: string; type: 'INCOME' | 'EXPENSE'; total: number; cnt: number }>();

  const byDate = new Map<string, { income: number; expense: number; count: number }>();
  for (const key of dateKeys) {
    byDate.set(key, { income: 0, expense: 0, count: 0 });
  }
  for (const row of results) {
    const entry = byDate.get(row.date);
    if (!entry) continue;
    entry.count += row.cnt;
    if (row.type === 'INCOME') entry.income = row.total;
    if (row.type === 'EXPENSE') entry.expense = row.total;
  }

  return dateKeys.map((date) => {
    const entry = byDate.get(date)!;
    return {
      date,
      income: entry.income,
      expense: entry.expense,
      net: entry.income - entry.expense,
      count: entry.count,
    };
  });
}

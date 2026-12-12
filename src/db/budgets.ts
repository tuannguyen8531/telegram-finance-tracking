import { AppError } from '../errors';
import type { Budget, BudgetStatus, BudgetWithUsage } from '../types';
import { newId } from '../utils/crypto';
import { nowIso } from '../utils/datetime';
import { assertMonth, assertPositiveSafeInteger } from '../utils/validation';
import { findCategoryById } from './categories';

interface BudgetRow {
  id: string;
  month: string;
  category_id: string | null;
  amount: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  revision: number;
}

interface BudgetUsageRow extends BudgetRow {
  category_name: string | null;
  spent: number;
}

function mapBudget(row: BudgetRow): Budget {
  return {
    id: row.id,
    month: row.month,
    categoryId: row.category_id ?? '',
    amount: row.amount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? '',
    revision: row.revision,
  };
}

export interface UpsertBudgetInput {
  month: string;
  categoryId?: string | null;
  amount: number;
}

/**
 * Sets (creates or updates amount of) an active budget for (month, categoryId).
 * Enforces docs/database.md and docs/plan.md Phase 7 rules:
 * - Only EXPENSE (non-archived on create; archived still editable on update) or empty categoryId (total budget)
 * - Unique active per (month, categoryId)
 * - Updates only amount & increments revision
 */
export async function upsertBudget(
  db: D1Database,
  input: UpsertBudgetInput,
): Promise<Budget> {
  const month = assertMonth(input.month, 'Tháng ngân sách');
  const amount = assertPositiveSafeInteger(input.amount, 'Hạn mức ngân sách');
  const categoryId = input.categoryId ? input.categoryId.trim() : null;

  const existing = categoryId
    ? await db
        .prepare(
          'SELECT * FROM budgets WHERE month = ? AND category_id = ? AND deleted_at IS NULL',
        )
        .bind(month, categoryId)
        .first<BudgetRow>()
    : await db
        .prepare(
          'SELECT * FROM budgets WHERE month = ? AND category_id IS NULL AND deleted_at IS NULL',
        )
        .bind(month)
        .first<BudgetRow>();

  const now = nowIso();

  if (existing) {
    const nextRevision = existing.revision + 1;
    const result = await db
      .prepare(
        `UPDATE budgets
         SET amount = ?, updated_at = ?, revision = ?
         WHERE id = ? AND deleted_at IS NULL AND revision = ?`,
      )
      .bind(amount, now, nextRevision, existing.id, existing.revision)
      .run();

    if ((result.meta?.changes ?? 0) === 0) {
      throw new AppError('CONFLICT', 'Ngân sách vừa được cập nhật, vui lòng thử lại.');
    }

    return {
      ...mapBudget(existing),
      amount,
      updatedAt: now,
      revision: nextRevision,
    };
  }

  if (categoryId) {
    const category = await findCategoryById(db, categoryId);
    if (!category || category.isArchived) {
      throw new AppError('VALIDATION_ERROR', 'Danh mục không tồn tại hoặc đã lưu trữ.');
    }
    if (category.type !== 'EXPENSE') {
      throw new AppError('VALIDATION_ERROR', 'Ngân sách chỉ áp dụng cho danh mục CHI TIÊU.');
    }
  }

  const id = newId();
  await db
    .prepare(
      `INSERT INTO budgets (id, month, category_id, amount, created_at, updated_at, deleted_at, revision)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 1)`,
    )
    .bind(id, month, categoryId, amount, now, now)
    .run();

  return {
    id,
    month,
    categoryId: categoryId ?? '',
    amount,
    createdAt: now,
    updatedAt: now,
    deletedAt: '',
    revision: 1,
  };
}

export async function softDeleteBudget(
  db: D1Database,
  id: string,
  expectedRevision?: number,
): Promise<void> {
  const now = nowIso();
  const result =
    expectedRevision !== undefined
      ? await db
          .prepare(
            `UPDATE budgets
             SET deleted_at = ?, updated_at = ?, revision = revision + 1
             WHERE id = ? AND deleted_at IS NULL AND revision = ?`,
          )
          .bind(now, now, id, expectedRevision)
          .run()
      : await db
          .prepare(
            `UPDATE budgets
             SET deleted_at = ?, updated_at = ?, revision = revision + 1
             WHERE id = ? AND deleted_at IS NULL`,
          )
          .bind(now, now, id)
          .run();

  if ((result.meta?.changes ?? 0) === 0) {
    throw new AppError(
      expectedRevision !== undefined ? 'CONFLICT' : 'NOT_FOUND',
      'Ngân sách không tồn tại, đã xóa hoặc đã được cập nhật trước đó.',
    );
  }
}

/**
 * Dynamically calculates spent/remaining/status per budget from active EXPENSE transactions in the month.
 */
export async function listBudgetsWithUsage(
  db: D1Database,
  month: string,
): Promise<BudgetWithUsage[]> {
  return listBudgetsForMonths(db, [month]);
}

export async function listBudgetsForMonths(db: D1Database, months: string[]): Promise<BudgetWithUsage[]> {
  if (!months.length) return [];
  for (const month of months) assertMonth(month, 'Tháng ngân sách');

  const { results } = await db
    .prepare(
      `SELECT
         b.*,
         c.name AS category_name,
         COALESCE((
           SELECT SUM(t.amount)
           FROM transactions t
           WHERE t.deleted_at IS NULL
             AND t.type = 'EXPENSE'
             AND t.date >= b.month || '-01' AND t.date < date(b.month || '-01', '+1 month')
             AND (b.category_id IS NULL OR t.category_id = b.category_id)
         ), 0) AS spent
       FROM budgets b
       LEFT JOIN categories c ON c.id = b.category_id
       WHERE b.deleted_at IS NULL AND b.month IN (SELECT value FROM json_each(?))
       ORDER BY (b.category_id IS NOT NULL) ASC, c.sort_order ASC`,
    )
    .bind(JSON.stringify(months))
    .all<BudgetUsageRow>();

  return results.map((row) => {
    const remaining = row.amount - row.spent;
    const percentUsed = row.amount > 0 ? Math.round((row.spent / row.amount) * 100) : 0;
    const status: BudgetStatus =
      row.spent < row.amount
        ? 'WITHIN'
        : row.spent === row.amount
          ? 'REACHED'
          : 'EXCEEDED';

    return {
      ...mapBudget(row),
      categoryName: row.category_name ?? 'Tổng chi tiêu tháng',
      spent: row.spent,
      remaining,
      percentUsed,
      status,
    };
  });
}

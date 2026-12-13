import { AppError } from '../errors';
import type { Category, CategoryType } from '../types';
import { newId } from '../utils/crypto';
import { nowIso } from '../utils/datetime';
import { transactionTypes, normalizeCategoryNameKey, normalizeVietnamese } from '../utils/format';
import { assertCategoryType, assertNonEmptyString } from '../utils/validation';

interface CategoryRow {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  sort_order: number;
  is_archived: number;
  created_at: string;
  updated_at: string;
}

function mapCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    icon: row.icon,
    color: row.color,
    sortOrder: row.sort_order,
    isArchived: row.is_archived === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function cleanCategoryName(raw: string): string {
  return assertNonEmptyString(raw, 'Tên danh mục')
    .normalize('NFC')
    .replace(/\s+/g, ' ');
}

export async function listCategories(
  db: D1Database,
  options?: { type?: CategoryType; includeArchived?: boolean },
): Promise<Category[]> {
  const conditions: string[] = [];
  const bindings: unknown[] = [];

  if (!options?.includeArchived) {
    conditions.push('is_archived = 0');
  }
  if (options?.type) {
    conditions.push('type = ?');
    bindings.push(options.type);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `SELECT * FROM categories ${where} ORDER BY sort_order ASC, name ASC`;
  const stmt = db.prepare(sql);
  const { results } =
    bindings.length > 0
      ? await stmt.bind(...bindings).all<CategoryRow>()
      : await stmt.all<CategoryRow>();

  return results.map(mapCategory);
}

export async function findCategoryById(db: D1Database, id: string): Promise<Category | null> {
  const row = await db
    .prepare('SELECT * FROM categories WHERE id = ?')
    .bind(id)
    .first<CategoryRow>();
  return row ? mapCategory(row) : null;
}

export async function findCategoryByName(
  db: D1Database,
  query: string,
  type?: CategoryType,
  includeArchived = false,
): Promise<Category | null> {
  const targetNfc = normalizeCategoryNameKey(query);
  const targetAscii = normalizeVietnamese(query);
  if (!targetNfc) return null;
  const categories = await listCategories(db, { type, includeArchived });
  return (
    categories.find((c) => normalizeCategoryNameKey(c.name) === targetNfc) ??
    categories.find((c) => normalizeVietnamese(c.name) === targetAscii) ??
    categories.find((c) => normalizeVietnamese(c.name).includes(targetAscii)) ??
    null
  );
}

export interface CreateCategoryInput {
  name: string;
  type: CategoryType | string;
  icon?: string;
  color?: string;
}

export async function createCategory(
  db: D1Database,
  input: CreateCategoryInput,
): Promise<Category> {
  const name = cleanCategoryName(input.name);
  const type = assertCategoryType(input.type);
  const icon = input.icon?.trim() || 'tag';
  const color = input.color?.trim() || (type === 'INCOME' ? '#16A34A' : '#64748B');

  const key = normalizeCategoryNameKey(name);
  const activeInType = await listCategories(db, { type, includeArchived: false });
  if (activeInType.some((c) => normalizeCategoryNameKey(c.name) === key)) {
    throw new AppError('CONFLICT', `Danh mục "${name}" (${transactionTypes[type]}) đã tồn tại.`);
  }

  const maxRow = await db
    .prepare('SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM categories')
    .first<{ max_order: number }>();
  const sortOrder = (maxRow?.max_order ?? 0) + 1;

  const id = newId();
  const now = nowIso();

  await db
    .prepare(
      `INSERT INTO categories (id, name, type, icon, color, sort_order, is_archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    )
    .bind(id, name, type, icon, color, sortOrder, now, now)
    .run();

  return {
    id,
    name,
    type,
    icon,
    color,
    sortOrder,
    isArchived: false,
    createdAt: now,
    updatedAt: now,
  };
}

export interface UpdateCategoryPatch {
  name?: string;
  type?: CategoryType | string;
  icon?: string;
  color?: string;
}

export async function updateCategory(
  db: D1Database,
  id: string,
  patch: UpdateCategoryPatch,
): Promise<Category> {
  const existing = await findCategoryById(db, id);
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Không tìm thấy danh mục.');
  }

  const targetType =
    patch.type !== undefined ? assertCategoryType(patch.type) : existing.type;
  const targetName =
    patch.name !== undefined ? cleanCategoryName(patch.name) : existing.name;
  const icon = patch.icon !== undefined ? patch.icon.trim() || existing.icon : existing.icon;
  const color = patch.color !== undefined ? patch.color.trim() || existing.color : existing.color;

  if (targetType !== existing.type) {
    const [txRef, budgetRef] = await Promise.all([
      db
        .prepare('SELECT 1 AS hit FROM transactions WHERE category_id = ? LIMIT 1')
        .bind(id)
        .first<{ hit: number }>(),
      db
        .prepare('SELECT 1 AS hit FROM budgets WHERE category_id = ? LIMIT 1')
        .bind(id)
        .first<{ hit: number }>(),
    ]);
    if (txRef || budgetRef) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Không thể đổi loại danh mục đã có giao dịch hoặc ngân sách tham chiếu.',
      );
    }
  }

  if (!existing.isArchived) {
    const key = normalizeCategoryNameKey(targetName);
    const activeInType = await listCategories(db, {
      type: targetType,
      includeArchived: false,
    });
    if (
      activeInType.some(
        (c) => c.id !== id && normalizeCategoryNameKey(c.name) === key,
      )
    ) {
      throw new AppError('CONFLICT', `Danh mục "${targetName}" (${transactionTypes[targetType]}) đã tồn tại.`);
    }
  }

  const now = nowIso();
  await db
    .prepare(
      `UPDATE categories
       SET name = ?, type = ?, icon = ?, color = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(targetName, targetType, icon, color, now, id)
    .run();

  return {
    ...existing,
    name: targetName,
    type: targetType,
    icon,
    color,
    updatedAt: now,
  };
}

export async function archiveCategory(db: D1Database, id: string): Promise<Category> {
  const existing = await findCategoryById(db, id);
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Không tìm thấy danh mục.');
  }
  const now = nowIso();
  await db
    .prepare('UPDATE categories SET is_archived = 1, updated_at = ? WHERE id = ?')
    .bind(now, id)
    .run();
  return { ...existing, isArchived: true, updatedAt: now };
}

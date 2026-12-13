import { transactionTypes } from '../utils/format';
import { AppError } from '../errors';
import type { QuickTemplateDetail, TransactionType } from '../types';
import { newId } from '../utils/crypto';
import { nowIso } from '../utils/datetime';
import {
  assertNonEmptyString,
  assertPositiveSafeInteger,
  assertTransactionType,
} from '../utils/validation';
import { findCategoryById } from './categories';
import { findWalletById } from './wallets';

interface QuickTemplateRow {
  id: string;
  name: string;
  type: TransactionType;
  amount: number;
  wallet_id: string;
  to_wallet_id: string | null;
  category_id: string | null;
  note: string;
  created_at: string;
  updated_at: string;
  wallet_name: string;
  to_wallet_name: string | null;
  category_name: string | null;
}

function mapTemplateRow(row: QuickTemplateRow): QuickTemplateDetail {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    amount: row.amount,
    walletId: row.wallet_id,
    toWalletId: row.to_wallet_id ?? '',
    categoryId: row.category_id ?? '',
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    walletName: row.wallet_name,
    toWalletName: row.to_wallet_name ?? '',
    categoryName: row.category_name ?? '',
  };
}

export interface CreateQuickTemplateInput {
  name: string;
  type: string;
  amount: number;
  walletId: string;
  toWalletId?: string;
  categoryId?: string;
  note?: string;
}

export async function createQuickTemplate(
  db: D1Database,
  input: CreateQuickTemplateInput,
): Promise<QuickTemplateDetail> {
  const name = assertNonEmptyString(input.name, 'Tên mẫu nhanh');
  const type = assertTransactionType(input.type);
  const amount = assertPositiveSafeInteger(input.amount, 'Số tiền');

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
      throw new AppError('VALIDATION_ERROR', 'Mẫu chuyển ví cần có ví đích.');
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
      throw new AppError('VALIDATION_ERROR', 'Mẫu thu/chi cần có danh mục.');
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
      `INSERT INTO quick_templates (
        id, name, type, amount, wallet_id, to_wallet_id, category_id, note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, name, type, amount, wallet.id, toWalletId, categoryId, note, now, now)
    .run();

  return {
    id,
    name,
    type,
    amount,
    walletId: wallet.id,
    toWalletId: toWalletId ?? '',
    categoryId: categoryId ?? '',
    note,
    createdAt: now,
    updatedAt: now,
    walletName: wallet.name,
    toWalletName,
    categoryName,
  };
}

export async function listQuickTemplates(db: D1Database): Promise<QuickTemplateDetail[]> {
  const { results } = await db
    .prepare(
      `SELECT t.*,
              w.name AS wallet_name,
              tw.name AS to_wallet_name,
              c.name AS category_name
       FROM quick_templates t
       JOIN wallets w ON w.id = t.wallet_id
       LEFT JOIN wallets tw ON tw.id = t.to_wallet_id
       LEFT JOIN categories c ON c.id = t.category_id
       ORDER BY t.name ASC`,
    )
    .all<QuickTemplateRow>();
  return results.map(mapTemplateRow);
}

export async function findQuickTemplateById(
  db: D1Database,
  id: string,
): Promise<QuickTemplateDetail | null> {
  const row = await db
    .prepare(
      `SELECT t.*,
              w.name AS wallet_name,
              tw.name AS to_wallet_name,
              c.name AS category_name
       FROM quick_templates t
       JOIN wallets w ON w.id = t.wallet_id
       LEFT JOIN wallets tw ON tw.id = t.to_wallet_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.id = ?`,
    )
    .bind(id)
    .first<QuickTemplateRow>();
  return row ? mapTemplateRow(row) : null;
}

export async function findQuickTemplateByShortId(
  db: D1Database,
  prefix: string,
): Promise<QuickTemplateDetail | null> {
  const cleaned = prefix.trim().toLowerCase();
  if (cleaned.length < 4) {
    throw new AppError('VALIDATION_ERROR', 'Mã ngắn mẫu nhanh cần ít nhất 4 ký tự.');
  }

  const { results } = await db
    .prepare(
      `SELECT t.*,
              w.name AS wallet_name,
              tw.name AS to_wallet_name,
              c.name AS category_name
       FROM quick_templates t
       JOIN wallets w ON w.id = t.wallet_id
       LEFT JOIN wallets tw ON tw.id = t.to_wallet_id
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE lower(t.id) LIKE ?
       LIMIT 2`,
    )
    .bind(`${cleaned}%`)
    .all<QuickTemplateRow>();

  if (results.length === 0) return null;
  if (results.length > 1) {
    throw new AppError('VALIDATION_ERROR', 'Mã ngắn khớp nhiều mẫu, vui lòng nhập dài hơn.');
  }
  return results[0] ? mapTemplateRow(results[0]) : null;
}

export async function deleteQuickTemplate(db: D1Database, id: string): Promise<void> {
  const res = await db.prepare('DELETE FROM quick_templates WHERE id = ?').bind(id).run();
  if ((res.meta?.changes ?? 0) === 0) {
    throw new AppError('NOT_FOUND', 'Không tìm thấy mẫu nhanh.');
  }
}

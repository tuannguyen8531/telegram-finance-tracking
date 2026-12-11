import { AppError } from '../errors';
import type { CategoryType, TransactionType, WalletType } from '../types';
import { isValidCalendarDate, isValidMonth } from './datetime';

const WALLET_TYPES = new Set<WalletType>(['CASH', 'BANK', 'EWALLET', 'OTHER']);
const CATEGORY_TYPES = new Set<CategoryType>(['INCOME', 'EXPENSE']);
const TRANSACTION_TYPES = new Set<TransactionType>(['INCOME', 'EXPENSE', 'TRANSFER']);

export function assertSafeInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new AppError('VALIDATION_ERROR', `${field} phải là số nguyên hợp lệ.`);
  }
  return value;
}

export function assertPositiveSafeInteger(value: unknown, field: string): number {
  const num = assertSafeInteger(value, field);
  if (num <= 0) {
    throw new AppError('VALIDATION_ERROR', `${field} phải lớn hơn 0.`);
  }
  return num;
}

export function assertNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new AppError('VALIDATION_ERROR', `${field} không được để trống.`);
  }
  return value.trim();
}

export function assertWalletType(value: unknown): WalletType {
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', 'Loại ví không hợp lệ (CASH, BANK, EWALLET, OTHER).');
  }
  const upper = value.trim().toUpperCase() as WalletType;
  if (!WALLET_TYPES.has(upper)) {
    throw new AppError('VALIDATION_ERROR', 'Loại ví không hợp lệ (CASH, BANK, EWALLET, OTHER).');
  }
  return upper;
}

export function assertCategoryType(value: unknown): CategoryType {
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', 'Loại danh mục không hợp lệ (INCOME, EXPENSE).');
  }
  const upper = value.trim().toUpperCase() as CategoryType;
  if (!CATEGORY_TYPES.has(upper)) {
    throw new AppError('VALIDATION_ERROR', 'Loại danh mục không hợp lệ (INCOME, EXPENSE).');
  }
  return upper;
}

export function assertTransactionType(value: unknown): TransactionType {
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', 'Loại giao dịch không hợp lệ (INCOME, EXPENSE, TRANSFER).');
  }
  const upper = value.trim().toUpperCase() as TransactionType;
  if (!TRANSACTION_TYPES.has(upper)) {
    throw new AppError('VALIDATION_ERROR', 'Loại giao dịch không hợp lệ (INCOME, EXPENSE, TRANSFER).');
  }
  return upper;
}

export function assertCalendarDate(value: unknown, field: string): string {
  if (typeof value !== 'string' || !isValidCalendarDate(value)) {
    throw new AppError('VALIDATION_ERROR', `${field} phải đúng định dạng YYYY-MM-DD.`);
  }
  return value;
}

export function assertMonth(value: unknown, field: string): string {
  if (typeof value !== 'string' || !isValidMonth(value)) {
    throw new AppError('VALIDATION_ERROR', `${field} phải đúng định dạng YYYY-MM.`);
  }
  return value;
}

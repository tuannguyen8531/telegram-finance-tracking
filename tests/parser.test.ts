import { describe, expect, it } from 'vitest';
import { fallbackParseTransaction, fallbackParseTransactions } from '../src/ai/parser';
import type { Category, Wallet } from '../src/types';

const WALLETS: Wallet[] = [
  {
    id: 'w-cash',
    name: 'Tiền mặt',
    type: 'CASH',
    openingBalance: 500_000,
    openedOn: '2026-01-01',
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'w-vcb',
    name: 'VCB',
    type: 'BANK',
    openingBalance: 10_000_000,
    openedOn: '2026-01-01',
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const CATEGORIES: Category[] = [
  {
    id: 'c-salary',
    name: 'Lương',
    type: 'INCOME',
    icon: 'wallet',
    color: '#16A34A',
    sortOrder: 1,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'c-food',
    name: 'Ăn uống',
    type: 'EXPENSE',
    icon: 'utensils',
    color: '#F97316',
    sortOrder: 5,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'c-other',
    name: 'Chi tiêu khác',
    type: 'EXPENSE',
    icon: 'ellipsis',
    color: '#64748B',
    sortOrder: 13,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('fallbackParseTransaction', () => {
  it('parses Vietnamese expense messages with food category and relative date', () => {
    const draft = fallbackParseTransaction('hôm qua ăn phở sáng 45k', WALLETS, CATEGORIES, '2026-12-11');
    expect(draft).not.toBeNull();
    expect(draft?.type).toBe('EXPENSE');
    expect(draft?.amount).toBe(45_000);
    expect(draft?.date).toBe('2026-12-10');
    expect(draft?.categoryId).toBe('c-food');
    expect(draft?.walletId).toBe('w-cash');
  });

  it('parses income messages with matched wallet', () => {
    const draft = fallbackParseTransaction('nhận lương 20tr vào VCB', WALLETS, CATEGORIES, '2026-12-11');
    expect(draft).not.toBeNull();
    expect(draft?.type).toBe('INCOME');
    expect(draft?.amount).toBe(20_000_000);
    expect(draft?.categoryId).toBe('c-salary');
    expect(draft?.walletId).toBe('w-vcb');
  });

  it('returns null when no amount is present', () => {
    const draft = fallbackParseTransaction('xin chào bot', WALLETS, CATEGORIES, '2026-12-11');
    expect(draft).toBeNull();
  });

  it('handles trailing sentence punctuation like "Mua truyện 60k."', () => {
    const draft = fallbackParseTransaction('Mua truyện 60k.', WALLETS, CATEGORIES, '2026-12-11');
    expect(draft).not.toBeNull();
    expect(draft?.type).toBe('EXPENSE');
    expect(draft?.amount).toBe(60_000);
    expect(draft?.note).toBe('Mua truyện');
  });
});

describe('fallbackParseTransactions', () => {
  it('parses multiple Vietnamese transactions in a single message', () => {
    const drafts = fallbackParseTransactions(
      'hôm qua ăn phở 45k, trưa cơm 50k; nhận lương 1,5tr vào VCB',
      WALLETS,
      CATEGORIES,
      '2026-12-11',
    );
    expect(drafts).toHaveLength(3);
    expect(drafts[0]?.amount).toBe(45_000);
    expect(drafts[0]?.date).toBe('2026-12-10');
    expect(drafts[1]?.amount).toBe(50_000);
    expect(drafts[1]?.date).toBe('2026-12-10');
    expect(drafts[2]?.amount).toBe(1_500_000);
    expect(drafts[2]?.type).toBe('INCOME');
    expect(drafts[2]?.walletId).toBe('w-vcb');
  });
});

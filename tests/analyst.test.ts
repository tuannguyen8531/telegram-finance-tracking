import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { answerFinanceQuestion } from '../src/ai/analyst';
import { createTestDb, type MockD1Database } from './helpers/mock-d1';
import { listCategories } from '../src/db/categories';
import { createWallet } from '../src/db/wallets';
import { upsertBudget } from '../src/db/budgets';
import { createTransactionsBatch, softDeleteTransaction } from '../src/db/transactions';

const today = '2026-12-13';
const year = { fromDate: '2026-01-01', toDate: today };
const sum = { operation: 'SUM', type: 'EXPENSE', ...year };
const run = vi.fn();
let db: MockD1Database;
let food: string;

beforeEach(async () => {
  db = createTestDb();
  const wallet = { type: 'CASH' as const, openingBalance: 1000000, openedOn: '2025-01-01' };
  const walletId = (await createWallet(db, { ...wallet, name: 'Tiền mặt' })).id;
  const other = (await createWallet(db, { ...wallet, name: 'VCB' })).id;
  const cats = await listCategories(db);
  food = cats.find(c => c.name === 'Ăn uống')!.id;
  const travel = cats.find(c => c.name === 'Di chuyển')!.id;
  const salary = cats.find(c => c.name === 'Lương')!.id;
  const expense = { walletId, type: 'EXPENSE', categoryId: food, amount: 40000, note: 'Cà phê' };
  const rows = await createTransactionsBatch(db, [
    { ...expense, date: '2025-12-31' },
    { ...expense, date: '2026-01-01', note: 'CÀ PHÊ sáng' },
    { ...expense, date: '2026-11-26', note: 'ca phe đá', walletId: other, amount: 20000 },
    { ...expense, date: '2026-12-01', note: 'Bữa tối', amount: 150000 },
    { ...expense, date: today, amount: 500000 },
    { ...expense, date: today, type: 'INCOME', categoryId: salary, amount: 900000 },
    { walletId, toWalletId: other, date: today, type: 'TRANSFER', amount: 700000, note: 'Cà phê' },
    ...Array.from({ length: 30 }, () => ({
      ...expense, date: today, categoryId: travel, amount: 10000, note: 'Ghi chú riêng tư',
    })),
  ], today);
  await softDeleteTransaction(db, rows[4]!.id, 1);
});

afterEach(() => {
  db.close();
  run.mockReset();
});

function ask(plan: unknown, question = 'Từ đầu năm đến nay tôi uống cà phê hết bao nhiêu?', narration = '') {
  run.mockResolvedValueOnce({ response: JSON.stringify(plan) });
  run.mockResolvedValueOnce({ response: narration });
  return answerFinanceQuestion(db, { run } as unknown as Ai, question, today);
}

it('sums old note matches, excludes transfers, income and deleted rows and narrates naturally', async () => {
  const answer = await ask(
    { ...sum, keyword: 'cà phê' },
    'Từ đầu năm đến nay tôi uống cà phê hết bao nhiêu?',
    'Từ đầu năm đến nay bạn đã chi 60.000 đ cho 2 giao dịch cà phê.',
  );
  expect(answer).toBe('Từ đầu năm đến nay bạn đã chi 60.000 đ cho 2 giao dịch cà phê.');
  const narratedFacts = JSON.parse(run.mock.calls[1]![1].messages[1].content).facts;
  expect(narratedFacts).toContain('Tổng: 60.000 đ');
  expect(narratedFacts).toContain('Số giao dịch: 2');
  expect(narratedFacts).toContain('01/01/2026 đến 13/12/2026');
  expect(run).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(run.mock.calls)).not.toContain('Ghi chú riêng tư');
  expect(JSON.stringify(run.mock.calls)).not.toContain('CÀ PHÊ sáng');
  expect(await ask({ ...sum, wallet: 'VCB', keyword: 'ca phe' })).toContain('20.000 đ');
});

it('uses categories rather than notes and reports the comparison even if narration fails', async () => {
  run.mockResolvedValueOnce({ response: JSON.stringify({
    ...sum, category: 'Ăn uống', fromDate: '2026-12-01',
    compare: { fromDate: '2026-11-01', toDate: '2026-11-30' },
  }) }).mockRejectedValueOnce(new Error('quota'));
  const text = await answerFinanceQuestion(db, { run } as unknown as Ai, 'Chi ăn uống so với tháng trước?', today);
  expect(text).toContain('Danh mục: Ăn uống');
  expect(text).toContain('150.000 đ');
  expect(text).toContain('20.000 đ');
  expect(text).toContain('cao hơn 130.000 đ');
  expect(run.mock.calls[1]![1].messages[1].content).not.toContain('Ghi chú riêng tư');
});

it('computes extrema, counts and averages over matching rows', async () => {
  const max = await ask({ ...sum, operation: 'MAX' }, 'Khoản chi lớn nhất trong năm là gì?');
  expect(max).toContain('150.000 đ');
  expect(max).toContain('Bữa tối');
  expect(await ask({ ...sum, operation: 'MIN', category: 'Ăn uống' })).toContain('20.000 đ');
  const count = await ask({ ...sum, operation: 'COUNT', amount: 10000 });
  expect(count).toContain('Số giao dịch: 30');
  expect(count).toContain('Tổng: 300.000 đ');
  expect(await ask({ ...sum, operation: 'AVG', keyword: 'cà phê' })).toContain('30.000 đ');
  expect(await ask({ ...sum, operation: 'MAX', keyword: 'không có' })).toContain('Không có giao dịch');
  expect(await ask({ ...sum, type: 'TRANSFER', wallet: 'VCB' })).toContain('700.000 đ');
});

it('keeps budget and balance queries available', async () => {
  await upsertBudget(db, { month: '2026-12', categoryId: food, amount: 300000 });
  expect(await ask({ operation: 'BUDGET', category: 'Ăn uống', fromDate: '2026-12-01', toDate: today }))
    .toContain('còn 150.000 đ');
  expect(await ask({ operation: 'BALANCE', wallet: 'VCB' })).toContain('VCB: 1.680.000 đ');
});

it('does not accept invented numbers from narration', async () => {
  const result = await ask(
    { operation: 'SUMMARY', ...year },
    'Nếu chi thêm 2tr thì sao?',
    'Tổng chi là 999.999 đ',
  );
  expect(result).toContain('Tổng chi dự kiến: 2.510.000 đ');
  expect(result).not.toContain('999.999');
});

it('binds literal note filters and does not interpret SQL or wildcard characters', async () => {
  for (const keyword of ['*', '?', '[', '%', "' OR 1=1 --"]) {
    expect(await ask({ ...sum, keyword })).toContain('Tổng: 0 đ');
  }
});

it('rejects invalid plans before accessing financial records instead of dropping filters', async () => {
  const prepare = vi.spyOn(db, 'prepare');
  for (const plan of [
    { ...sum, operation: 'DELETE' }, { ...sum, sql: 'DROP TABLE transactions' },
    { ...sum, category: 'Không tồn tại' }, { ...sum, wallet: 'Không có ví' },
    { ...sum, keyword: '' }, { ...sum, type: 'ALL' }, { ...sum, amount: -1 },
    { ...sum, fromDate: '2026-02-30' }, { ...sum, toDate: '2027-01-01' },
    { ...sum, toDate: '2025-12-31' }, { ...sum, compare: { ...year, field: 'note' } },
  ]) expect(await ask(plan)).toContain('Chưa xác định');
  expect(prepare.mock.calls.every(([sql]) => !/transactions/i.test(sql))).toBe(true);
});

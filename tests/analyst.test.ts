import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { answerFinanceQuestion, budgetFactBlocks, hasInventedNumbers } from '../src/ai/analyst';
import { createTestDb, type MockD1Database } from './helpers/mock-d1';
import { listCategories } from '../src/db/categories';
import { createDebt } from '../src/db/debts';
import { createRecurringRule } from '../src/db/recurring';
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

it('queries debts, recurring rules, monthly trends and top transaction lists', async () => {
  const wallets = await db.prepare('SELECT id FROM wallets ORDER BY name').all<{ id: string }>();
  const walletId = wallets.results[0]!.id;

  await createDebt(db, {
    direction: 'LENT',
    person: 'Minh',
    amount: 1_200_000,
    walletId,
    note: 'Ứng tiền đi ăn',
    dueDate: '2026-12-01',
  });
  await createDebt(db, {
    direction: 'BORROWED',
    person: 'Lan',
    amount: 300_000,
    walletId,
    note: 'Mượn tạm',
  });
  await createRecurringRule(db, {
    name: 'Tiền internet',
    type: 'EXPENSE',
    amount: 220_000,
    walletId,
    categoryId: food,
    dayOfMonth: 5,
    note: 'VNPT',
  });

  const debtAnswer = await ask({ operation: 'DEBT' }, 'Ai đang nợ tôi?');
  expect(debtAnswer).toContain('Đang cho vay: 1.200.000 đ');
  expect(debtAnswer).toContain('Đang đi vay: 300.000 đ');
  expect(debtAnswer).toContain('Số khoản quá hạn: 1');
  expect(debtAnswer).toContain('Minh');

  const recurringAnswer = await ask({ operation: 'RECURRING' }, 'Có khoản định kỳ nào không?');
  expect(recurringAnswer).toContain('Tiền internet');
  expect(recurringAnswer).toContain('220.000 đ');

  const trendAnswer = await ask({ operation: 'TREND', months: 2, toMonth: '2026-12' }, 'Xu hướng 2 tháng?');
  expect(trendAnswer).toContain('11/2026');
  expect(trendAnswer).toContain('12/2026');
  expect(trendAnswer).toContain('Tháng chi cao nhất: 12/2026');

  const topList = await ask(
    { operation: 'LIST', type: 'EXPENSE', ...year, sortBy: 'amount', limit: 3 },
    'Top 3 khoản chi lớn nhất?',
  );
  expect(topList).toContain('150.000 đ');
  expect(topList).toContain('Bữa tối');

  // Enriched SUMMARY (daily average, category share %, and period comparison deltas)
  const summaryCompare = await ask(
    {
      operation: 'SUMMARY',
      fromDate: '2026-12-01',
      toDate: today,
      compare: { fromDate: '2026-11-01', toDate: '2026-11-30' },
    },
    'Tháng này chi trung bình mỗi ngày và tăng bao nhiêu phần trăm so với tháng trước?',
  );
  expect(summaryCompare).toContain('Chi tiêu trung bình/ngày (13 ngày):');
  expect(summaryCompare).toContain('%');
  expect(summaryCompare).toContain('So sánh giữa hai kỳ');

  // Flexible BUDGET without fromDate/toDate (defaults to current month or explicit month)
  await upsertBudget(db, { month: '2026-12', categoryId: food, amount: 300000 });
  const budgetFlexible = await ask({ operation: 'BUDGET', category: 'Ăn uống' }, 'Ngân sách ăn uống?');
  expect(budgetFlexible).toContain('Ngân sách tháng 12/2026');
  expect(budgetFlexible).toContain('còn 150.000 đ');

  // BALANCE reports wallet balances separately from debt records
  const balanceAnswer = await ask({ operation: 'BALANCE' }, 'Tổng tài sản hiện tại?');
  expect(balanceAnswer).toContain('Tổng tài sản:');
  expect(balanceAnswer).not.toContain('Thực có sau vay nợ:');
});

it('supports parallel multi-tool steps and multi-turn agent reasoning with hard step cap', async () => {
  const wallets = await db.prepare('SELECT id FROM wallets ORDER BY name').all<{ id: string }>();
  const walletId = wallets.results[0]!.id;
  await createDebt(db, {
    direction: 'LENT',
    person: 'An',
    amount: 500_000,
    walletId,
  });

  // Parallel steps in 1 turn: BALANCE + DEBT
  run.mockResolvedValueOnce({
    response: JSON.stringify({
      steps: [{ operation: 'BALANCE' }, { operation: 'DEBT' }],
    }),
  });
  run.mockResolvedValueOnce({ response: '' });
  const combined = await answerFinanceQuestion(
    db,
    { run } as unknown as Ai,
    'Số dư và sổ nợ hiện tại thế nào?',
    today,
  );
  expect(combined).toContain('Tổng tài sản:');
  expect(combined).toContain('Đang cho vay: 500.000 đ');
  expect(run).toHaveBeenCalledTimes(2);
  run.mockReset();

  // Multi-turn loop: step 1 TREND (continue: true) -> step 2 LIST (continue: true) -> step 3 done
  run.mockResolvedValueOnce({
    response: JSON.stringify({ operation: 'TREND', months: 2, toMonth: '2026-12', continue: true }),
  });
  run.mockResolvedValueOnce({
    response: JSON.stringify({
      operation: 'LIST',
      type: 'EXPENSE',
      fromDate: '2026-12-01',
      toDate: today,
      sortBy: 'amount',
      limit: 2,
      continue: true,
    }),
  });
  run.mockResolvedValueOnce({
    response: JSON.stringify({
      done: true,
      answer: 'Tháng 12/2026 có khoản chi lớn nhất là Bữa tối 150.000 đ.',
    }),
  });
  const prepare = vi.spyOn(db, 'prepare');
  const multiTurn = await answerFinanceQuestion(
    db,
    { run } as unknown as Ai,
    'Tháng nào gần đây chi nhiều nhất và khoản lớn nhất là gì?',
    today,
  );
  expect(prepare.mock.calls.filter(([sql]) => sql.includes('SELECT id, name, type FROM categories'))).toHaveLength(1);
  prepare.mockRestore();
  expect(multiTurn).toBe('Tháng 12/2026 có khoản chi lớn nhất là Bữa tối 150.000 đ.');
  expect(run).toHaveBeenCalledTimes(3);
  run.mockReset();

  // Rejects done on step 1 (before querying DB), oversized LIST limit, future TREND, and > 3 parallel steps
  for (const invalid of [
    { done: true, answer: 'Bịa số 999.000 đ' },
    { operation: 'LIST', ...year, limit: 99 },
    { operation: 'TREND', months: 3, toMonth: '2027-01' },
    { steps: [{ operation: 'BALANCE' }, { operation: 'DEBT' }, { operation: 'RECURRING' }, { operation: 'TREND' }] },
  ]) {
    run.mockReset();
    run.mockResolvedValueOnce({ response: JSON.stringify(invalid) });
    const res = await answerFinanceQuestion(db, { run } as unknown as Ai, 'Kiểm tra plan lỗi', today);
    expect(res).toContain('Chưa xác định');
    expect(run).toHaveBeenCalledTimes(1);
  }
});

it('matches debt person exactly before folded/word match and asks when ambiguous', async () => {
  const wallets = await db.prepare('SELECT id FROM wallets ORDER BY name').all<{ id: string }>();
  const walletId = wallets.results[0]!.id;

  await createDebt(db, { direction: 'LENT', person: 'An', amount: 100_000, walletId });
  await createDebt(db, { direction: 'LENT', person: 'Lan', amount: 200_000, walletId });
  await createDebt(db, { direction: 'LENT', person: 'Anh', amount: 300_000, walletId });

  const exactAn = await ask({ operation: 'DEBT', person: 'An' }, 'An nợ tôi bao nhiêu?');
  expect(exactAn).toContain('Đang cho vay: 100.000 đ');
  expect(exactAn).not.toContain('600.000 đ');
  expect(exactAn).not.toContain('Lan');
  expect(exactAn).not.toContain('Anh');

  await createDebt(db, { direction: 'LENT', person: 'Nguyễn Minh', amount: 150_000, walletId });
  await createDebt(db, { direction: 'LENT', person: 'Trần Minh', amount: 250_000, walletId });
  const ambiguous = await ask({ operation: 'DEBT', person: 'Minh' }, 'Minh nợ tôi bao nhiêu?');
  expect(ambiguous).toContain('Có nhiều người khớp tên');
  expect(ambiguous).toContain('Nguyễn Minh');
  expect(ambiguous).toContain('Trần Minh');
});

it('rejects rescaled or sign-flipped numbers in hasInventedNumbers and preserves trailing fact blocks', () => {
  const source = 'Chi tiêu: 150.000 đ\n01/12/2026 đến 13/12/2026';
  expect(hasInventedNumbers('Tháng 12/2026 bạn chi 150.000 đ.', source)).toBe(false);
  expect(hasInventedNumbers('Bạn chi 150.000.000 đ.', source)).toBe(true);
  expect(hasInventedNumbers('Bạn chi -150.000 đ.', source)).toBe(true);
  expect(hasInventedNumbers('Bạn chi −150.000 đ.', source)).toBe(true);

  const longListA = 'Danh sách A\n' + Array.from({ length: 80 }, (_, i) => `Dòng A ${i}: 50.000 đ`).join('\n');
  const longListB = 'Danh sách B\n' + Array.from({ length: 80 }, (_, i) => `Dòng B ${i}: 60.000 đ`).join('\n');
  const balanceBlock = 'Số dư hiện tại\nVCB: 1.680.000 đ\nTổng tài sản: 2.000.000 đ';
  const budgeted = budgetFactBlocks([longListA, longListB, balanceBlock], 1000);
  expect(budgeted.length).toBeLessThanOrEqual(1050);
  expect(budgeted).toContain('Số dư hiện tại');
  expect(budgeted).toContain('Tổng tài sản: 2.000.000 đ');
});

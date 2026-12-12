import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRecurringRule, processDueRecurringRules } from '../src/db/recurring';
import { listWallets, createWallet, calculateTotalAssets } from '../src/db/wallets';
import { listCategories, createCategory } from '../src/db/categories';
import { createTransactionsBatch, listTransactions } from '../src/db/transactions';
import { listBudgetsWithUsage, upsertBudget } from '../src/db/budgets';
import { parseTransactionsCsv } from '../src/utils/csv';
import { buildCsv } from '../src/utils/format';
import { createTestDb, type MockD1Database } from './helpers/mock-d1';

let db: MockD1Database;
let walletId: string;
let categoryId: string;
const date = '2026-02-28';
beforeEach(async () => {
  db = createTestDb();
  walletId = (await createWallet(db, { name: 'Cash', type: 'CASH', openedOn: date, openingBalance: 0 })).id;
  categoryId = (await listCategories(db, { type: 'EXPENSE' }))[0]!.id;
});
afterEach(() => db.close());

it.each([5, 10, 20, 50])('processes %i due rules within the statement budget', async count => {
  for (let i = 0; i < count; i++) {
    await createRecurringRule(db, { name: 'Bill ' + i, walletId, categoryId, dayOfMonth: 31,
      type: 'EXPENSE', amount: 10 });
  }
  const queries = vi.spyOn(db, 'prepare');
  const run = await processDueRecurringRules(db, date);
  expect(run.created).toHaveLength(count);
  expect(run.skipped).toEqual([]);
  expect(queries.mock.calls.length).toBe(5);
  expect(await calculateTotalAssets(db)).toBe(-10 * count);
  expect((await processDueRecurringRules(db, date)).created).toHaveLength(0);
});

it('imports 100 rows, reconciles 10k entries and exports 5000 rows', async () => {
  for (let i = 1; i < 20; i++) await createWallet(db, {
    name: 'Wallet ' + i, type: 'CASH', openedOn: date, openingBalance: 0,
  });
  for (let i = 13; i < 100; i++) await createCategory(db, { name: 'Item ' + i, type: 'EXPENSE' });
  const wallets = await listWallets(db);
  const cats = await listCategories(db, { type: 'EXPENSE' });
  for (const cat of cats.slice(0, 30)) {
    await upsertBudget(db, { month: '2026-02', categoryId: cat.id, amount: 50000 });
  }
  const headers = ['date', 'type', 'amount', 'wallet', 'category', 'note'];
  const row = [date, 'EXPENSE', '10', 'Cash', cats[0]!.name, 'Ví dụ, "CSV"'];
  const csv = (n: number) => buildCsv(headers, Array.from({ length: n }, () => row));
  expect(parseTransactionsCsv(csv(101), wallets, cats, date).errors).toHaveLength(1);
  const { drafts, errors } = parseTransactionsCsv(csv(100), wallets, cats, date);
  expect(errors).toEqual([]);
  const queries = vi.spyOn(db, 'prepare');
  await createTransactionsBatch(db, drafts.map(d => ({ ...d, id: d.requestId })), date);
  expect(queries.mock.calls.length).toBe(4);
  for (let i = 1; i < 100; i++) await createTransactionsBatch(db, drafts, date);
  expect(await calculateTotalAssets(db)).toBe(-100000);
  const budgets = await listBudgetsWithUsage(db, '2026-02');
  expect(budgets).toHaveLength(30);
  expect(budgets.find(b => b.categoryId === cats[0]!.id)?.spent).toBe(100000);
  const txs = await listTransactions(db, { month: '2026-02', limit: 5000 });
  const output = buildCsv(headers, txs.map(t => [t.date, t.type, t.amount, t.walletName, t.categoryName, t.note]));
  expect(output.trim().split('\n')).toHaveLength(5001);
});

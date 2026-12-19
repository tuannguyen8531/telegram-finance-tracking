import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listBudgetsWithUsage, softDeleteBudget, upsertBudget } from '../src/db/budgets';
import {
  archiveCategory,
  createCategory,
  findCategoryByName,
  listCategories,
  updateCategory,
} from '../src/db/categories';
import { createDebt, deleteDebt, listDebts, settleDebt } from '../src/db/debts';
import {
  createQuickTemplate,
  deleteQuickTemplate,
  findQuickTemplateByShortId,
  listQuickTemplates,
} from '../src/db/templates';
import {
  createRecurringRule,
  deleteRecurringRule,
  effectiveDayOfMonth,
  listRecurringRules,
  processDueRecurringRules,
  setRecurringRuleActive,
} from '../src/db/recurring';
import { tryMarkUpdateProcessed } from '../src/db/pending';
import {
  createTransaction,
  createTransactionsBatch,
  getPeriodSummary,
  listTransactions,
  restoreTransaction,
  softDeleteTransaction,
  updateTransaction,
} from '../src/db/transactions';
import {
  archiveWallet,
  calculateTotalAssets,
  createWallet,
  listWalletsWithBalances,
  updateWallet,
} from '../src/db/wallets';
import { AppError } from '../src/errors';
import { createTestDb, type MockD1Database } from './helpers/mock-d1';

const TODAY = '2026-12-12';

async function expectAppError(fn: Promise<unknown>, code: AppError['code']): Promise<void> {
  try {
    await fn;
    throw new Error(`Expected AppError(${code}) but resolved`);
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe(code);
  }
}

describe('Finance Business Rules (docs/plan.md)', () => {
  let db: MockD1Database;

  beforeEach(() => {
    db = createTestDb();
  });

  afterEach(() => {
    db.close();
  });

  it('matches §10.2 finance calculation scenario and recalculates on edit/delete/restore', async () => {
    const walletA = await createWallet(db, {
      name: 'Ví A',
      type: 'CASH',
      openingBalance: 1_000_000,
      openedOn: '2026-12-01',
    });
    const walletB = await createWallet(db, {
      name: 'Ví B',
      type: 'BANK',
      openingBalance: 500_000,
      openedOn: '2026-12-01',
    });

    const food = await findCategoryByName(db, 'Ăn uống', 'EXPENSE');
    const salary = await findCategoryByName(db, 'Lương', 'INCOME');
    expect(food).not.toBeNull();
    expect(salary).not.toBeNull();

    // Chi 100.000 VND từ Ví A
    const expenseTx = await createTransaction(
      db,
      {
        date: '2026-12-10',
        type: 'EXPENSE',
        amount: 100_000,
        walletId: walletA.id,
        categoryId: food!.id,
        note: 'Ăn tối',
      },
      TODAY,
    );

    // Chuyển 200.000 VND từ A sang B
    await createTransaction(
      db,
      {
        date: '2026-12-10',
        type: 'TRANSFER',
        amount: 200_000,
        walletId: walletA.id,
        toWalletId: walletB.id,
        note: 'Chuyển khoản',
      },
      TODAY,
    );

    // Thu 500.000 VND vào B
    await createTransaction(
      db,
      {
        date: '2026-12-11',
        type: 'INCOME',
        amount: 500_000,
        walletId: walletB.id,
        categoryId: salary!.id,
        note: 'Thưởng thêm',
      },
      TODAY,
    );

    const balances = await listWalletsWithBalances(db);
    expect(balances.find((w) => w.id === walletA.id)?.balance).toBe(700_000);
    expect(balances.find((w) => w.id === walletB.id)?.balance).toBe(1_200_000);
    expect(await calculateTotalAssets(db)).toBe(1_900_000);

    const summary = await getPeriodSummary(db, { month: '2026-12' });
    expect(summary.totalIncome).toBe(500_000);
    expect(summary.totalExpense).toBe(100_000);
    expect(summary.net).toBe(400_000);
    expect(summary.count).toBe(2);
    expect(summary.transferCount).toBe(1);

    // Edit expense from 100k -> 150k, verify revision increments and balances update
    const updated = await updateTransaction(
      db,
      expenseTx.id,
      { amount: 150_000, expectedRevision: 1 },
      TODAY,
    );
    expect(updated.revision).toBe(2);
    expect(await calculateTotalAssets(db)).toBe(1_850_000);

    // Soft delete expense -> balances & summary exclude it
    await softDeleteTransaction(db, expenseTx.id, 2);
    expect(await calculateTotalAssets(db)).toBe(2_000_000);
    expect((await getPeriodSummary(db, { month: '2026-12' })).totalExpense).toBe(0);

    // Restore expense -> balances reflect it again
    const restored = await restoreTransaction(db, expenseTx.id);
    expect(restored.revision).toBe(4);
    expect(await calculateTotalAssets(db)).toBe(1_850_000);
  });

  it('rejects all mandatory §10.1 invalid transaction inputs', async () => {
    const wallet = await createWallet(db, {
      name: 'Ví chính',
      type: 'CASH',
      openingBalance: 0,
      openedOn: '2026-12-05',
    });
    const archivedWallet = await createWallet(db, {
      name: 'Ví cũ',
      type: 'CASH',
      openingBalance: 0,
      openedOn: '2026-12-01',
    });
    await archiveWallet(db, archivedWallet.id);

    const food = (await findCategoryByName(db, 'Ăn uống', 'EXPENSE'))!;
    const salary = (await findCategoryByName(db, 'Lương', 'INCOME'))!;
    const archivedCat = await createCategory(db, { name: 'Tạm thời', type: 'EXPENSE' });
    await archiveCategory(db, archivedCat.id);

    // Amount = 0, negative, float, unsafe integer
    for (const badAmount of [0, -50_000, 12.5, Number.MAX_SAFE_INTEGER + 1]) {
      await expectAppError(
        createTransaction(
          db,
          { date: TODAY, type: 'EXPENSE', amount: badAmount, walletId: wallet.id, categoryId: food.id },
          TODAY,
        ),
        'VALIDATION_ERROR',
      );
    }

    // Category/type mismatch
    await expectAppError(
      createTransaction(
        db,
        { date: TODAY, type: 'EXPENSE', amount: 50_000, walletId: wallet.id, categoryId: salary.id },
        TODAY,
      ),
      'VALIDATION_ERROR',
    );

    // Non-existent & archived wallet
    await expectAppError(
      createTransaction(
        db,
        { date: TODAY, type: 'EXPENSE', amount: 50_000, walletId: 'missing-id', categoryId: food.id },
        TODAY,
      ),
      'VALIDATION_ERROR',
    );
    await expectAppError(
      createTransaction(
        db,
        { date: TODAY, type: 'EXPENSE', amount: 50_000, walletId: archivedWallet.id, categoryId: food.id },
        TODAY,
      ),
      'VALIDATION_ERROR',
    );

    // Archived category
    await expectAppError(
      createTransaction(
        db,
        { date: TODAY, type: 'EXPENSE', amount: 50_000, walletId: wallet.id, categoryId: archivedCat.id },
        TODAY,
      ),
      'VALIDATION_ERROR',
    );

    // Transfer to same wallet
    await expectAppError(
      createTransaction(
        db,
        { date: TODAY, type: 'TRANSFER', amount: 50_000, walletId: wallet.id, toWalletId: wallet.id },
        TODAY,
      ),
      'VALIDATION_ERROR',
    );

    // Invalid calendar date, future date, date before wallet openedOn
    await expectAppError(
      createTransaction(
        db,
        { date: '2026-02-29', type: 'EXPENSE', amount: 50_000, walletId: wallet.id, categoryId: food.id },
        TODAY,
      ),
      'VALIDATION_ERROR',
    );
    await expectAppError(
      createTransaction(
        db,
        { date: '2026-12-13', type: 'EXPENSE', amount: 50_000, walletId: wallet.id, categoryId: food.id },
        TODAY,
      ),
      'VALIDATION_ERROR',
    );
    await expectAppError(
      createTransaction(
        db,
        { date: '2026-12-04', type: 'EXPENSE', amount: 50_000, walletId: wallet.id, categoryId: food.id },
        TODAY,
      ),
      'VALIDATION_ERROR',
    );

    // Invalid date range in listTransactions / getPeriodSummary
    await expectAppError(
      listTransactions(db, { fromDate: '2026-12-12', toDate: '2026-12-01' }),
      'VALIDATION_ERROR',
    );
    await expectAppError(
      getPeriodSummary(db, { fromDate: '2026-12-12', toDate: '2026-12-01' }),
      'VALIDATION_ERROR',
    );
  });

  it('enforces duplicate request IDs (including soft-deleted) and optimistic revision conflicts', async () => {
    const wallet = await createWallet(db, {
      name: 'Tiền mặt',
      type: 'CASH',
      openingBalance: 100_000,
      openedOn: '2026-12-01',
    });
    const food = (await findCategoryByName(db, 'Ăn uống', 'EXPENSE'))!;

    const requestId = 'req-unique-0001';
    const tx = await createTransaction(
      db,
      { id: requestId, date: TODAY, type: 'EXPENSE', amount: 30_000, walletId: wallet.id, categoryId: food.id },
      TODAY,
    );

    // Retry with same request ID rejected
    await expectAppError(
      createTransaction(
        db,
        { id: requestId, date: TODAY, type: 'EXPENSE', amount: 30_000, walletId: wallet.id, categoryId: food.id },
        TODAY,
      ),
      'DUPLICATE_REQUEST',
    );

    // Soft-deleted request ID is still rejected to prevent retry duplication
    await softDeleteTransaction(db, tx.id, 1);
    await expectAppError(
      createTransaction(
        db,
        { id: requestId, date: TODAY, type: 'EXPENSE', amount: 30_000, walletId: wallet.id, categoryId: food.id },
        TODAY,
      ),
      'DUPLICATE_REQUEST',
    );

    // Revision conflict on update & delete
    const tx2 = await createTransaction(
      db,
      { date: TODAY, type: 'EXPENSE', amount: 20_000, walletId: wallet.id, categoryId: food.id },
      TODAY,
    );
    await updateTransaction(db, tx2.id, { amount: 25_000, expectedRevision: 1 }, TODAY);

    await expectAppError(
      updateTransaction(db, tx2.id, { amount: 30_000, expectedRevision: 1 }, TODAY),
      'CONFLICT',
    );
    await expectAppError(softDeleteTransaction(db, tx2.id, 1), 'CONFLICT');
  });

  it('enforces wallet archive rules, negative balances, and total assets', async () => {
    const wallet = await createWallet(db, {
      name: 'Ví chi tiêu',
      type: 'CASH',
      openingBalance: 50_000,
      openedOn: '2026-12-01',
    });
    const food = (await findCategoryByName(db, 'Ăn uống', 'EXPENSE'))!;

    // Spend 100k -> balance becomes -50k (negative balances allowed per §5.2)
    await createTransaction(
      db,
      { date: TODAY, type: 'EXPENSE', amount: 100_000, walletId: wallet.id, categoryId: food.id },
      TODAY,
    );
    const balances = await listWalletsWithBalances(db);
    expect(balances[0]?.balance).toBe(-50_000);

    // Cannot archive wallet with balance !== 0
    await expectAppError(archiveWallet(db, wallet.id), 'VALIDATION_ERROR');

    // Update openingBalance to 100k so net balance becomes 0 -> archive succeeds
    await updateWallet(db, wallet.id, { name: 'Ví chi tiêu cũ', openingBalance: 100_000 });
    const archived = await archiveWallet(db, wallet.id);
    expect(archived.isArchived).toBe(true);
  });

  it('enforces category NFC duplicate-name rules and blocks type changes when referenced', async () => {
    const foodCat = (await findCategoryByName(db, 'Ăn uống', 'EXPENSE'))!;
    // Same type, case/whitespace variant rejected
    await expectAppError(
      createCategory(db, { name: '  ăn   UỐNG ', type: 'EXPENSE' }),
      'CONFLICT',
    );

    // Different type (INCOME) with same name is allowed
    const incomeFood = await createCategory(db, { name: 'Ăn uống', type: 'INCOME' });
    expect(incomeFood.type).toBe('INCOME');

    // Archiving frees up the name for reuse
    await archiveCategory(db, incomeFood.id);
    const reused = await createCategory(db, { name: 'Ăn uống', type: 'INCOME' });
    expect(reused.id).not.toBe(incomeFood.id);

    // Type change blocked once referenced by a transaction (even if soft-deleted)
    const wallet = await createWallet(db, {
      name: 'Ví A',
      type: 'CASH',
      openingBalance: 100_000,
      openedOn: '2026-12-01',
    });
    const tx = await createTransaction(
      db,
      { date: TODAY, type: 'EXPENSE', amount: 10_000, walletId: wallet.id, categoryId: foodCat.id },
      TODAY,
    );
    await softDeleteTransaction(db, tx.id, 1);

    await expectAppError(
      updateCategory(db, foodCat.id, { type: 'INCOME' }),
      'VALIDATION_ERROR',
    );

    // Unreferenced category CAN change type
    const unused = await createCategory(db, { name: 'Danh mục mới', type: 'EXPENSE' });
    const changed = await updateCategory(db, unused.id, { type: 'INCOME' });
    expect(changed.type).toBe('INCOME');

    // Budget reference also blocks type change (even after soft-deleting the budget)
    const budgetCat = await createCategory(db, { name: 'Ngân sách test', type: 'EXPENSE' });
    const budget = await upsertBudget(db, {
      month: '2026-12',
      categoryId: budgetCat.id,
      amount: 500_000,
    });
    await softDeleteBudget(db, budget.id, budget.revision);
    await expectAppError(
      updateCategory(db, budgetCat.id, { type: 'INCOME' }),
      'VALIDATION_ERROR',
    );

    const activeCats = await listCategories(db);
    expect(activeCats.length).toBeGreaterThanOrEqual(13);
  });

  it('tracks budget WITHIN / REACHED / EXCEEDED statuses, soft delete, and archived-category updates', async () => {
    const wallet = await createWallet(db, {
      name: 'Ví chính',
      type: 'CASH',
      openingBalance: 2_000_000,
      openedOn: '2026-12-01',
    });
    const food = (await findCategoryByName(db, 'Ăn uống', 'EXPENSE'))!;
    const travel = (await findCategoryByName(db, 'Di chuyển', 'EXPENSE'))!;

    const totalBudget = await upsertBudget(db, { month: '2026-12', amount: 500_000 });
    await upsertBudget(db, { month: '2026-12', categoryId: food.id, amount: 200_000 });

    // Spend 200k on food -> food is REACHED (200k/200k), total is WITHIN (200k/500k)
    await createTransaction(
      db,
      { date: TODAY, type: 'EXPENSE', amount: 200_000, walletId: wallet.id, categoryId: food.id },
      TODAY,
    );
    let usages = await listBudgetsWithUsage(db, '2026-12');
    expect(usages.find((b) => b.categoryId === food.id)?.status).toBe('REACHED');
    expect(usages.find((b) => !b.categoryId)?.status).toBe('WITHIN');

    // Spend 100k more on food -> food is EXCEEDED (300k/200k)
    await createTransaction(
      db,
      { date: TODAY, type: 'EXPENSE', amount: 100_000, walletId: wallet.id, categoryId: food.id },
      TODAY,
    );
    usages = await listBudgetsWithUsage(db, '2026-12');
    expect(usages.find((b) => b.categoryId === food.id)?.status).toBe('EXCEEDED');

    // Archive food category -> updating existing budget amount still works, creating NEW budget on archived fails
    await archiveCategory(db, food.id);
    const updatedFoodBudget = await upsertBudget(db, {
      month: '2026-12',
      categoryId: food.id,
      amount: 400_000,
    });
    expect(updatedFoodBudget.revision).toBe(2);

    await archiveCategory(db, travel.id);
    await expectAppError(
      upsertBudget(db, { month: '2026-12', categoryId: travel.id, amount: 300_000 }),
      'VALIDATION_ERROR',
    );

    // Soft-delete total budget -> re-creating it creates a fresh active budget
    await softDeleteBudget(db, totalBudget.id, totalBudget.revision);
    const recreated = await upsertBudget(db, { month: '2026-12', amount: 600_000 });
    expect(recreated.id).not.toBe(totalBudget.id);
    expect(recreated.revision).toBe(1);
  });

  it('commits batch transactions atomically and rolls back all if any item fails validation', async () => {
    const wallet = await createWallet(db, {
      name: 'Tiền mặt',
      type: 'CASH',
      openingBalance: 1_000_000,
      openedOn: '2026-12-01',
    });
    const food = (await findCategoryByName(db, 'Ăn uống', 'EXPENSE'))!;

    // Batch with 1 valid item and 1 future-date item -> nothing should be saved
    await expectAppError(
      createTransactionsBatch(
        db,
        [
          { date: '2026-12-10', type: 'EXPENSE', amount: 45_000, walletId: wallet.id, categoryId: food.id, note: 'Phở' },
          { date: '2026-12-20', type: 'EXPENSE', amount: 50_000, walletId: wallet.id, categoryId: food.id, note: 'Tương lai' },
        ],
        TODAY,
      ),
      'VALIDATION_ERROR',
    );
    expect(await listTransactions(db)).toHaveLength(0);

    // Valid batch succeeds atomically
    const saved = await createTransactionsBatch(
      db,
      [
        { date: '2026-12-11', type: 'EXPENSE', amount: 45_000, walletId: wallet.id, categoryId: food.id, note: 'Phở sáng' },
        { date: '2026-12-11', type: 'EXPENSE', amount: 55_000, walletId: wallet.id, categoryId: food.id, note: 'Cơm trưa' },
      ],
      TODAY,
    );
    expect(saved).toHaveLength(2);
    expect(await calculateTotalAssets(db)).toBe(900_000);

    // Search filter matches note substring
    const searchResults = await listTransactions(db, { search: 'phở' });
    expect(searchResults).toHaveLength(1);
    expect(searchResults[0]?.note).toBe('Phở sáng');
  });

  it('deduplicates Telegram update_id values', async () => {
    expect(await tryMarkUpdateProcessed(db, 987654321)).toBe(true);
    expect(await tryMarkUpdateProcessed(db, 987654321)).toBe(false);
    expect(await tryMarkUpdateProcessed(db, 987654322)).toBe(true);
  });

  it('processes monthly recurring rules idempotently with month-end day clamping', async () => {
    expect(effectiveDayOfMonth(31, 2026, 2)).toBe(28);
    expect(effectiveDayOfMonth(31, 2028, 2)).toBe(29);
    expect(effectiveDayOfMonth(31, 2026, 4)).toBe(30);

    const wallet = await createWallet(db, {
      name: 'VCB',
      type: 'BANK',
      openingBalance: 10_000_000,
      openedOn: '2026-01-01',
    });
    const categories = await listCategories(db, { type: 'EXPENSE' });
    const housing = categories.find((c) => c.name === 'Nhà ở')!;

    const rule = await createRecurringRule(db, {
      name: 'Tiền thuê nhà',
      type: 'EXPENSE',
      amount: 4_000_000,
      walletId: wallet.id,
      categoryId: housing.id,
      dayOfMonth: 31,
      note: 'Tiền nhà hàng tháng',
    });

    // Before due day in February 2026 -> nothing runs
    const beforeDue = await processDueRecurringRules(db, '2026-02-27');
    expect(beforeDue.created).toHaveLength(0);

    // On Feb 28 (clamped from 31) -> creates 1 transaction
    const onDue = await processDueRecurringRules(db, '2026-02-28');
    expect(onDue.created).toHaveLength(1);
    expect(onDue.created[0]?.transaction.date).toBe('2026-02-28');
    expect(onDue.created[0]?.transaction.amount).toBe(4_000_000);

    // Running again in the same month is idempotent
    const secondRun = await processDueRecurringRules(db, '2026-02-28');
    expect(secondRun.created).toHaveLength(0);

    // Pause prevents next month's run
    await setRecurringRuleActive(db, rule.id, false);
    const pausedRun = await processDueRecurringRules(db, '2026-03-31');
    expect(pausedRun.created).toHaveLength(0);

    // Resume allows March run, then delete cleans up
    await setRecurringRuleActive(db, rule.id, true);
    const marchRun = await processDueRecurringRules(db, '2026-03-31');
    expect(marchRun.created).toHaveLength(1);
    expect(marchRun.created[0]?.transaction.date).toBe('2026-03-31');

    await deleteRecurringRule(db, rule.id);
    expect(await listRecurringRules(db)).toHaveLength(0);
  });

  it('creates, looks up by short id, and deletes quick templates', async () => {
    const wallet = await createWallet(db, {
      name: 'Tiền mặt',
      type: 'CASH',
      openingBalance: 500_000,
      openedOn: '2026-01-01',
    });
    const categories = await listCategories(db, { type: 'EXPENSE' });
    const food = categories.find((c) => c.name === 'Ăn uống')!;

    const tpl = await createQuickTemplate(db, {
      name: 'Cà phê sáng',
      type: 'EXPENSE',
      amount: 35_000,
      walletId: wallet.id,
      categoryId: food.id,
      note: 'Cà phê sữa đá',
    });

    const list = await listQuickTemplates(db);
    expect(list).toHaveLength(1);
    expect(list[0]?.name).toBe('Cà phê sáng');

    const found = await findQuickTemplateByShortId(db, tpl.id.slice(0, 8));
    expect(found?.id).toBe(tpl.id);

    await deleteQuickTemplate(db, tpl.id);
    expect(await listQuickTemplates(db)).toHaveLength(0);
  });

  it('tracks lent/borrowed debts, defaults settlement to ledger-only, and optionally records a UUID transaction', async () => {
    const wallet = await createWallet(db, {
      name: 'VCB',
      type: 'BANK',
      openingBalance: 1_000_000,
      openedOn: '2026-01-01',
    });

    const lent = await createDebt(db, {
      direction: 'cho vay',
      person: 'Minh',
      amount: 500_000,
      walletId: wallet.id,
      note: 'Cho mượn tiền mặt',
      dueDate: '2026-12-20',
    });
    expect(lent.direction).toBe('LENT');
    expect(await listDebts(db)).toHaveLength(1);

    // Default settlement marks settled without altering wallet balance
    const { debt: settledOnly, transaction: noTx } = await settleDebt(db, lent.id, TODAY);
    expect(settledOnly.status).toBe('SETTLED');
    expect(noTx).toBeNull();
    expect(await calculateTotalAssets(db)).toBe(1_000_000);
    expect(await listDebts(db, false)).toHaveLength(0);
    expect(await listDebts(db, true)).toHaveLength(1);

    // Settling again throws CONFLICT
    await expect(settleDebt(db, lent.id, TODAY)).rejects.toThrow();

    // Optional settlement with transaction records a regular UUID transaction (no debt- prefix)
    const advance = await createDebt(db, {
      direction: 'cho vay',
      person: 'Lan',
      amount: 300_000,
      walletId: wallet.id,
      note: 'Ứng tiền ăn nhóm',
    });
    const { debt: settledWithTx, transaction } = await settleDebt(db, advance.id, TODAY, {
      recordTransaction: true,
    });
    expect(settledWithTx.status).toBe('SETTLED');
    expect(transaction).not.toBeNull();
    expect(transaction!.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(transaction!.type).toBe('INCOME');
    expect(transaction!.amount).toBe(300_000);
    expect(await calculateTotalAssets(db)).toBe(1_300_000);

    await deleteDebt(db, lent.id);
    await deleteDebt(db, advance.id);
    expect(await listDebts(db, true)).toHaveLength(0);
  });
});

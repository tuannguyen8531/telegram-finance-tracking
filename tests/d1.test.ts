import { openDebtNet } from '../src/db/debts';
import { loadAnalysisContext, saveAnalysisContext } from '../src/db/analysis-context';
import { transactionMetric } from '../src/db/analysis';
import { createRecurringRule, processDueRecurringRules } from '../src/db/recurring';
import { expect, it } from 'vitest';
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler';
import { createTransactionsBatch, listTransactionPage } from '../src/db/transactions';
import { createPendingAction, findPendingActionByMessageId, getPendingAction, pendingConfirmation, takeIntentChoice, updatePendingAction } from '../src/db/pending';
import { createWallet } from '../src/db/wallets';
import { listCategories } from '../src/db/categories';
import { migrationScripts } from './helpers/mock-d1';

it('local D1 migrates, rolls back a failed batch and imports 100 rows once', async () => {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({
    configPath: 'tests/wrangler.jsonc', persist: false,
  });
  try {
    const db = proxy.env.DB;
    for (const script of migrationScripts()) {
      await db.batch(unstable_splitSqlQuery(script).map(sql => db.prepare(sql)));
    }
    const plans = [{ operation: 'BALANCE' }];
    await saveAnalysisContext(db, '42', '1', [21, 22], plans);
    expect(await loadAnalysisContext(db, '42', { userId: '1', repliedToId: 21 })).toEqual(plans);
    expect(await loadAnalysisContext(db, '42', { userId: '1' })).toEqual(plans);
    expect(await loadAnalysisContext(db, '42', { userId: '2' })).toBeUndefined();
    expect(await loadAnalysisContext(db, '43', { userId: '1', repliedToId: 22 })).toBeUndefined();
    const date = '2026-01-01';
    const wallet = await createWallet(db, {
      name: 'Test', type: 'CASH', openingBalance: 0, openedOn: date,
    });
    expect(await openDebtNet(db)).toBeNull();
    const debt = (id: string, direction: string, status = 'OPEN') => db.prepare(
      `INSERT INTO debts(id, direction, person, amount, wallet_id, status, created_at, updated_at)
       VALUES (?, ?, 'Test', 10000, ?, ?, ?, ?)`,
    ).bind(id, direction, wallet.id, status, date, date).run();
    await debt('1', 'BORROWED');
    await debt('2', 'LENT', 'SETTLED');
    expect(await openDebtNet(db)).toBe(-10000);
    await debt('3', 'LENT');
    expect(await openDebtNet(db)).toBe(0);

    const draft = await createPendingAction(db, '42', 'CREATE_TRANSACTION', { previewMessageId: 7 });
    await db.batch(Array.from({ length: 22 }, (_, i) => db.prepare(
      `INSERT INTO telegram_pending_actions VALUES (?, '42', 'CREATE_TRANSACTION', ?, '2099', '2098')`,
    ).bind('extra-' + i, i ? JSON.stringify({ previewMessageId: 100 + i }) : 'malformed')));
    expect((await findPendingActionByMessageId(db, '42', 7))?.id).toBe(draft);
    expect(await findPendingActionByMessageId(db, '43', 7)).toBeNull();
    expect(await findPendingActionByMessageId(db, '42', 99)).toBeNull();
    const category = (await listCategories(db, { type: 'EXPENSE' }))[0]!;
    const inputs = Array.from({ length: 100 }, (_, i) => ({
      date, type: 'EXPENSE' as const, id: 'test-' + i, amount: 10,
      walletId: wallet.id, categoryId: category.id, note: i % 2 ? 'Ăn uống CÀ PHÊ' : 'Ăn uống ca phe',
    }));
    const count = () => db.prepare('SELECT COUNT(*) AS n FROM transactions').first('n');
    await expect(createTransactionsBatch(db, inputs, date, {
      existsSql: 'SELECT 1', bindings: [],
      write: db.prepare("UPDATE transactions SET amount = -1 WHERE id = 'test-0'"),
    })).rejects.toThrow();
    expect(await count()).toBe(0);
    const choice = await createPendingAction(db, '42', 'CHOOSE_INTENT', { text: '40k' });
    expect(await takeIntentChoice(db, choice, '43')).toBeNull();
    const clicks = await Promise.all([takeIntentChoice(db, choice, '42'), takeIntentChoice(db, choice, '42')]);
    expect(clicks.filter(Boolean)).toEqual([{ text: '40k' }]);
    const token = await createPendingAction(db, '42', 'CREATE_TRANSACTION', inputs);
    const stale = pendingConfirmation(db, token, '42', inputs);
    const edited = inputs.map(item => ({ ...item, amount: 20 }));
    await updatePendingAction(db, token, '42', edited);
    await expect(createTransactionsBatch(db, inputs, date, stale)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await count()).toBe(0);
    expect((await getPendingAction(db, token, '42'))?.payload).toEqual(edited);
    await createTransactionsBatch(db, edited, date, pendingConfirmation(db, token, '42', edited));
    expect(await getPendingAction(db, token, '42')).toBeNull();
    expect(await db.prepare('SELECT SUM(amount) AS total FROM transactions').first('total')).toBe(2000);
    await expect(createTransactionsBatch(db, inputs, date)).rejects.toMatchObject({ code: 'DUPLICATE_REQUEST' });
    expect(await count()).toBe(100);
    expect(await transactionMetric(db, {
      operation: 'SUM', type: 'EXPENSE', fromDate: date, toDate: date,
      keyword: 'AN UONG', categoryIds: [category.id], walletId: wallet.id,
    })).toEqual({ value: 2000, count: 100, total: 2000 });
    expect(await transactionMetric(db, {
      operation: 'COUNT', type: 'EXPENSE', fromDate: date, toDate: date,
      keyword: 'Cà phê, ăn uống, đi du lịch, giày dép',
    })).toEqual({ value: 0, count: 0, total: 0 });
    expect(await transactionMetric(db, {
      operation: 'COUNT', type: 'EXPENSE', fromDate: date, toDate: date, keyword: 'cà phê',
    })).toEqual({ value: 100, count: 100, total: 2000 });
    const ids = new Set<string>();
    let cursor = 0;
    for (let i = 0; i < 10; i++) {
      const page = await listTransactionPage(db, { fromDate: date, toDate: date, limit: 10 }, cursor);
      expect(page).toHaveLength(10);
      for (const row of page) ids.add(row.id);
      cursor = page[9]!.cursor;
    }
    expect(ids.size).toBe(100);
    expect(await listTransactionPage(db, { limit: 10 }, cursor)).toHaveLength(0);
    for (let i = 0; i < 50; i++) {
      await createRecurringRule(db, { name: 'Test ' + i, type: 'EXPENSE', amount: 10,
        walletId: wallet.id, categoryId: category.id, dayOfMonth: 1 });
    }
    const runs = await Promise.all([processDueRecurringRules(db, date), processDueRecurringRules(db, date)]);
    expect(runs.flatMap(r => r.skipped)).toEqual([]);
    expect(runs.flatMap(r => r.created)).toHaveLength(50);
    expect(await count()).toBe(150);
  } finally {
    await proxy.dispose();
  }
}, 20000);

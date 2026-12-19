import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runDailyCron } from '../src/cron';
import { listBudgetsWithUsage, upsertBudget } from '../src/db/budgets';
import { listCategories } from '../src/db/categories';
import { createDebt, settleDebt } from '../src/db/debts';
import { createPendingAction } from '../src/db/pending';
import { createRecurringRule, processDueRecurringRules } from '../src/db/recurring';
import { getSetting } from '../src/db/settings';
import {
  createTransaction, createTransactionsBatch, restoreTransaction,
  softDeleteTransaction, updateTransaction,
} from '../src/db/transactions';
import { createWallet, listWalletsWithBalances } from '../src/db/wallets';
import worker from '../src/index';
import { TelegramClient } from '../src/telegram/client';
import type { AppEnv } from '../src/types';
import { createTestDb, type MockD1Database } from './helpers/mock-d1';

const date = '2026-02-28';
let db: MockD1Database;
let walletId: string;
let categoryId: string;
const wallet = { type: 'CASH' as const, openingBalance: 1000, openedOn: '2026-01-01' };
const expense = () => ({ date, walletId, categoryId, type: 'EXPENSE' as const, amount: 100 });
const rows = () => db.sqlite.prepare('SELECT * FROM transactions').all();
const defaultTelegramFetch = async (_input: RequestInfo | URL, _init?: RequestInit) =>
  Response.json({ ok: true, result: true });
const telegram = vi.fn(defaultTelegramFetch);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(date + 'T10:00:00Z'));
  vi.stubGlobal('fetch', telegram);
  db = createTestDb();
  walletId = (await createWallet(db, { ...wallet, name: 'A' })).id;
  categoryId = (await listCategories(db, { type: 'EXPENSE' }))[0]!.id;
});

afterEach(() => {
  db.close();
  telegram.mockReset().mockImplementation(defaultTelegramFetch);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('FIN-01 keeps both balances correct across transfer edits, deletion and restore', async () => {
  const toWalletId = (await createWallet(db, { ...wallet, name: 'B' })).id;
  const balances = async () => Object.fromEntries(
    (await listWalletsWithBalances(db)).map(w => [w.name, w.balance]),
  );
  const tx = await createTransaction(db, { date, walletId, toWalletId, type: 'TRANSFER', amount: 100 });
  expect(await balances()).toEqual({ A: 900, B: 1100 });
  await updateTransaction(db, tx.id, { amount: 250, expectedRevision: 1 });
  expect(await balances()).toEqual({ A: 750, B: 1250 });
  await softDeleteTransaction(db, tx.id, 2);
  expect(await balances()).toEqual({ A: 1000, B: 1000 });
  await restoreTransaction(db, tx.id);
  expect(await balances()).toEqual({ A: 750, B: 1250 });
});

it('FIN-02 commits one concurrent insert and one edit per revision', async () => {
  const save = () => createTransaction(db, { ...expense(), id: 'same' });
  const results = await Promise.allSettled([save(), save()]);
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  const edits = await Promise.allSettled([200, 300].map(amount =>
    updateTransaction(db, 'same', { amount, expectedRevision: 1 })));
  expect(edits.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(rows()).toMatchObject([{ revision: 2 }]);
});

it('FIN-03 rolls back a real SQL failure on the second valid row', async () => {
  db.sqlite.exec("CREATE TRIGGER fail BEFORE INSERT ON transactions WHEN NEW.amount=200 BEGIN SELECT RAISE(ABORT,'fault'); END");
  await expect(createTransactionsBatch(db, [expense(), { ...expense(), amount: 200 }])).rejects.toThrow('fault');
  expect(rows()).toHaveLength(0);
});

it('FIN-04 rolls back a failed settlement and serializes concurrent retries', async () => {
  const debt = await createDebt(db, { direction: 'cho vay', person: 'A', walletId, amount: 100 });
  db.sqlite.exec("CREATE TRIGGER fail BEFORE UPDATE ON debts BEGIN SELECT RAISE(ABORT,'fault'); END");
  await expect(settleDebt(db, debt.id, date, { recordTransaction: true })).rejects.toThrow('fault');
  expect(rows()).toHaveLength(0);
  db.sqlite.exec('DROP TRIGGER fail');
  const results = await Promise.allSettled([
    settleDebt(db, debt.id, date, { recordTransaction: true }),
    settleDebt(db, debt.id, date, { recordTransaction: true }),
  ]);
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(rows()).toHaveLength(1);
  expect(String(rows()[0]!.id)).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  expect(db.sqlite.prepare('SELECT status, settled_tx_id FROM debts').get())
    .toMatchObject({ status: 'SETTLED', settled_tx_id: rows()[0]!.id });
  expect((await listWalletsWithBalances(db))[0]?.balance).toBe(1100);
});

it('FIN-05 retries a failed month marker once and respects soft deletion', async () => {
  await createRecurringRule(db, { ...expense(), name: 'Rent', dayOfMonth: 31 });
  db.sqlite.exec("CREATE TRIGGER fail BEFORE UPDATE ON recurring_rules BEGIN SELECT RAISE(ABORT,'fault'); END");
  const run = () => processDueRecurringRules(db, date);
  expect((await run()).skipped).toHaveLength(1);
  expect(rows()).toHaveLength(0);
  db.sqlite.exec('DROP TRIGGER fail');
  const runs = await Promise.all([run(), run()]);
  expect(runs.flatMap(r => r.created)).toHaveLength(1);
  expect(runs.flatMap(r => r.skipped)).toEqual([]);
  expect(rows()).toMatchObject([{ date }]);
  expect(String(rows()[0]!.id)).toMatch(
    /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  await softDeleteTransaction(db, String(rows()[0]!.id));
  db.sqlite.exec('UPDATE recurring_rules SET last_run_month=NULL');
  await run();
  expect(rows()).toMatchObject([{ deleted_at: expect.any(String) }]);
  expect(db.sqlite.prepare('SELECT last_run_month FROM recurring_rules').get()?.last_run_month).toBe('2026-02');
});

it('FIN-06 recalculates both monthly budgets when moving an expense', async () => {
  const months = ['2026-01', '2026-02'];
  for (const month of months) await upsertBudget(db, { month, amount: 500 });
  const spent = () => Promise.all(months.map(async m => (await listBudgetsWithUsage(db, m))[0]?.spent));
  const tx = await createTransaction(db, expense());
  expect(await spent()).toEqual([0, 100]);
  await updateTransaction(db, tx.id, { date: '2026-01-31', expectedRevision: 1 });
  expect(await spent()).toEqual([100, 0]);
});

function preview(ttl = 15, chat = 42) {
  return createPendingAction(db, String(chat), 'CREATE_TRANSACTION', {
    drafts: [{ ...expense(), requestId: crypto.randomUUID(), walletName: 'A', categoryName: 'Food' }],
  }, ttl);
}

function callback(data: string, update = 1, user = 7, chat = 42, secret = 'secret') {
  const env = {
    DB: db, AI: {} as Ai, TELEGRAM_BOT_TOKEN: 'fake', TELEGRAM_CHAT_ID: '42',
    TELEGRAM_ALLOWED_USER_ID: '7', TELEGRAM_WEBHOOK_SECRET: 'secret',
  } as AppEnv;
  return worker.fetch(new Request('https://local/telegram/webhook', {
    method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': secret },
    body: JSON.stringify({ update_id: update, callback_query: {
      id: String(update), from: { id: user }, message: { message_id: 3, chat: { id: chat } }, data,
    } }),
  }), env, {} as ExecutionContext);
}

it('TG-01 rejects the wrong secret, user or chat before any processing', async () => {
  const data = 'confirm:' + await preview();
  expect((await callback(data, 1, 7, 42, 'bad')).status).toBe(401);
  await callback(data, 2, 8);
  await callback('confirm:' + await preview(15, 43), 3, 7, 43);
  expect(rows()).toHaveLength(0);
  expect(telegram).not.toHaveBeenCalled();
  expect(db.sqlite.prepare('SELECT * FROM telegram_processed_updates').all()).toHaveLength(0);
});

it('TG-02 ignores replayed, cancelled, expired and concurrent confirmations', async () => {
  const cancelled = await preview();
  await callback('cancel:' + cancelled);
  await callback('confirm:' + cancelled, 2);
  await callback('confirm:' + await preview(-1), 3);
  expect(rows()).toHaveLength(0);
  const data = 'confirm:' + await preview();
  await Promise.all([callback(data, 4), callback(data, 5)]);
  const calls = telegram.mock.calls.length;
  await callback(data, 4);
  expect(telegram).toHaveBeenCalledTimes(calls);
  expect(rows()).toHaveLength(1);
});

it('TG-03 keeps the button usable after SQL failure and never reports a committed save as failed', async () => {
  const data = 'confirm:' + await preview();
  db.sqlite.exec("CREATE TRIGGER fail BEFORE INSERT ON transactions BEGIN SELECT RAISE(ABORT,'fault'); END");
  await callback(data);
  expect(rows()).toHaveLength(0);
  expect(telegram).toHaveBeenCalledTimes(1);
  db.sqlite.exec('DROP TRIGGER fail');
  telegram.mockRejectedValueOnce(new Error('network'));
  await callback(data, 2);
  expect(rows()).toHaveLength(1);
  expect(JSON.stringify(telegram.mock.calls)).not.toContain('Lỗi lưu giao dịch');
  await callback(data, 3);
  expect(rows()).toHaveLength(1);
});

it('returns 503 before registration so Telegram can retry, then processes the update once', async () => {
  const data = 'confirm:' + await preview();
  db.sqlite.exec("CREATE TRIGGER fail BEFORE INSERT ON telegram_processed_updates BEGIN SELECT RAISE(ABORT,'busy'); END");
  expect((await callback(data)).status).toBe(503);
  expect(rows()).toHaveLength(0);
  db.sqlite.exec('DROP TRIGGER fail');
  expect((await callback(data)).status).toBe(200);
  await callback(data);
  expect(rows()).toHaveLength(1);
});

it('serializes ten concurrent confirmations', async () => {
  const data = 'confirm:' + await preview();
  await Promise.all(Array.from({ length: 10 }, (_, i) => callback(data, i + 1)));
  expect(rows()).toHaveLength(1);
});

it('previews text on quota errors and asks for clarification before creating incomplete drafts', async () => {
  const env = {
    DB: db, AI: { run: vi.fn().mockRejectedValue(new Error('quota')) } as unknown as Ai,
    TELEGRAM_BOT_TOKEN: 'fake', TELEGRAM_CHAT_ID: '42',
    TELEGRAM_WEBHOOK_SECRET: '',
  };
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) } as unknown as ExecutionContext;
  const send = (text: string, update_id: number) => worker.fetch(new Request('https://local/telegram/webhook', {
    method: 'POST', body: JSON.stringify({ update_id,
      message: { message_id: update_id, from: { id: 42 }, chat: { id: 42 }, text } }),
  }), env, ctx);
  await send('hôm trước mua đồ 40k', 1);
  await send('phở 45k, cà phê, xăng 100k', 2);
  expect(JSON.stringify(telegram.mock.calls)).toContain('DD/MM/YYYY');
  expect(JSON.stringify(telegram.mock.calls)).toContain('cà phê');
  expect(db.sqlite.prepare('SELECT * FROM telegram_pending_actions').all()).toHaveLength(0);
  const queries = vi.spyOn(db, 'prepare');
  await send('phở 45k, cà phê 25k', 3);
  await Promise.all(pending);
  expect(queries.mock.calls.length).toBeLessThanOrEqual(8);
  expect(db.sqlite.prepare('SELECT * FROM telegram_pending_actions').all()).toHaveLength(1);
  expect(rows()).toHaveLength(0);
});

it('reports a failure after registration without replaying the same callback', async () => {
  const data = 'confirm:' + await preview();
  const prepare = db.prepare.bind(db);
  const spy = vi.spyOn(db, 'prepare').mockImplementation(sql => {
    if (sql.includes('SELECT * FROM telegram_pending_actions')) throw new Error('storage unavailable');
    return prepare(sql);
  });
  expect((await callback(data)).status).toBe(200);
  spy.mockRestore();
  expect(JSON.stringify(telegram.mock.calls)).toContain('kiểm tra sổ');
  await callback(data);
  expect(rows()).toHaveLength(0);
  await callback(data, 2);
  expect(rows()).toHaveLength(1);
});

it('distinguishes closed drafts and never replaces a saved receipt with a cancellation', async () => {
  const token = await preview();
  await callback('confirm:' + token);
  expect(rows()).toHaveLength(1);
  telegram.mockClear();
  await callback('cancel:' + token, 2);
  expect(JSON.stringify(telegram.mock.calls)).toContain('đã được lưu');
  expect(JSON.stringify(telegram.mock.calls)).not.toContain('editMessageText');
  const cancelled = await preview();
  await callback('cancel:' + cancelled, 3);
  await callback('confirm:' + cancelled, 4);
  expect(JSON.stringify(telegram.mock.calls)).toContain('đã bị hủy');
  await callback('confirm:' + await preview(-1), 5);
  expect(JSON.stringify(telegram.mock.calls)).toContain('đã hết hạn');
  expect(rows()).toHaveLength(1);
});

it('does not mark monthly backup complete when sendDocument fails, and retries next day', async () => {
  await createTransaction(db, expense());
  const env: AppEnv = {
    DB: db,
    AI: {} as Ai,
    TELEGRAM_BOT_TOKEN: 'fake',
    TELEGRAM_CHAT_ID: '42',
    TELEGRAM_ALLOWED_USER_ID: '7',
    TELEGRAM_WEBHOOK_SECRET: '',
  };

  telegram.mockImplementation(async (input) => {
    if (String(input).endsWith('/sendDocument')) {
      return new Response('server error', { status: 500 });
    }
    return Response.json({ ok: true, result: { message_id: 1 } });
  });

  await runDailyCron(env, '2026-03-01');
  expect(await getSetting(db, 'lastMonthlyBackupMonth')).toBeNull();

  telegram.mockImplementation(async () => Response.json({ ok: true, result: { message_id: 2 } }));
  await runDailyCron(env, '2026-03-02');
  expect(await getSetting(db, 'lastMonthlyBackupMonth')).toBe('2026-02');
});

it('handles sendDocument timeout without aborting daily cron cleanup', async () => {
  await createTransaction(db, expense());
  const expired = await preview(-10);

  const env: AppEnv = {
    DB: db,
    AI: {} as Ai,
    TELEGRAM_BOT_TOKEN: 'fake',
    TELEGRAM_CHAT_ID: '42',
    TELEGRAM_ALLOWED_USER_ID: '7',
    TELEGRAM_WEBHOOK_SECRET: '',
  };

  const realTimeout = AbortSignal.timeout.bind(AbortSignal);
  const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(10));
  telegram.mockImplementation((input, init) => {
    if (String(input).endsWith('/sendDocument')) {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return new Promise<Response>((_resolve, reject) => {
        init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true });
      });
    }
    return Promise.resolve(Response.json({ ok: true, result: { message_id: 1 } }));
  });

  try {
    await expect(runDailyCron(env, '2026-03-01')).resolves.toBeUndefined();
  } finally {
    timeoutSpy.mockRestore();
  }
  expect(await getSetting(db, 'lastMonthlyBackupMonth')).toBeNull();
  const remainingPending = db.sqlite
    .prepare('SELECT COUNT(*) AS count FROM telegram_pending_actions WHERE id = ?')
    .get(expired) as { count: number };
  expect(remainingPending.count).toBe(0);
});

it('attaches an AbortSignal timeout to every TelegramClient fetch call', async () => {
  const client = new TelegramClient('fake');
  await client.sendMessage('42', 'hello');
  await client.editMessageText('42', 1, 'updated');
  await client.answerCallbackQuery('cb1', 'ok');
  expect(await client.sendDocument('42', 'backup.csv', 'a,b\n1,2')).toBe(true);

  const callsBeforeDownload = telegram.mock.calls.length;
  telegram
    .mockResolvedValueOnce(Response.json({ ok: true, result: { file_path: 'doc/a.jpg', file_size: 4 } }))
    .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3, 4])));
  const downloaded = await client.downloadFile('file-1');
  expect(downloaded?.bytes).toEqual(new Uint8Array([1, 2, 3, 4]));
  expect(telegram.mock.calls.length).toBe(callsBeforeDownload + 2);

  for (const [, init] of telegram.mock.calls) {
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  }
});

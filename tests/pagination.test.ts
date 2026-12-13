import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createTestDb, type MockD1Database } from './helpers/mock-d1';
import { listCategories } from '../src/db/categories';
import { createTransactionsBatch } from '../src/db/transactions';
import { createWallet } from '../src/db/wallets';
import { handleTelegramUpdate } from '../src/telegram/webhook';
import { helpPage } from '../src/telegram/help';
import type { InlineKeyboardButton } from '../src/telegram/client';
import type { AppEnv } from '../src/types';

let db: MockD1Database;
const date = '2026-02-28';
const search = 'Bữa trưa tại nhà hàng bên cạnh văn phòng tháng hai';
let update = 0;
type Message = { text: string; message_id?: number; reply_markup?: { inline_keyboard: InlineKeyboardButton[][] } };
const calls: { method: string; body: Message }[] = [];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(date + 'T10:00:00Z'));
  db = createTestDb();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ method: url.split('/').at(-1)!, body: JSON.parse(String(init.body)) });
    return Response.json({ ok: true, result: { message_id: 123 } });
  });
  const wallet = { type: 'CASH' as const, openingBalance: 0, openedOn: '2025-01-01' };
  const walletId = (await createWallet(db, { ...wallet, name: 'A' })).id;
  const toWalletId = (await createWallet(db, { ...wallet, name: 'B' })).id;
  const categoryId = (await listCategories(db, { type: 'EXPENSE' }))[0]!.id;
  await createTransactionsBatch(db, [
    ...Array.from({ length: 21 }, (_, i) => ({
      date, walletId, categoryId, type: 'EXPENSE', amount: 100, note: search + ' ' + i,
    })),
    { date, walletId, toWalletId, type: 'TRANSFER', amount: 42, note: 'Chuyển' },
    { date: '2025-12-31', walletId, categoryId, type: 'EXPENSE', amount: 42, note: 'Năm trước' },
  ], date);
});

afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  calls.length = 0;
});

const buttons = (msg: Message) => msg.reply_markup?.inline_keyboard.flat() ?? [];
async function run(input: string, previous?: Message) {
  calls.length = 0;
  const env = { DB: db, AI: {} as Ai, TELEGRAM_WEBHOOK_SECRET: '', TELEGRAM_CHAT_ID: '42', TELEGRAM_BOT_TOKEN: 'fake' } as AppEnv;
  const from = { id: 42 };
  const message = { chat: from, message_id: 123, from, text: previous?.text ?? input };
  await handleTelegramUpdate(env, { waitUntil() {} }, {
    update_id: ++update,
    ...(previous ? { callback_query: { message, id: String(update), from, data: input } } : { message }),
  });
  expect(calls.map(c => c.method)).toEqual(previous ? ['answerCallbackQuery', 'editMessageText'] : ['sendMessage']);
  const body = calls.at(-1)!.body;
  if (previous) expect(body.message_id).toBe(123);
  for (const b of buttons(body)) expect(new TextEncoder().encode(b.callback_data).length).toBeLessThanOrEqual(64);
  return body;
}

function click(msg: Message, label: string) {
  const next = buttons(msg).find(b => b.text === label);
  expect(next).toBeDefined();
  return run(next!.callback_data, msg);
}

it.each(['/month 02/2026', '/year 2026', '/report 01/02/2026 | 28/02/2026'])(
  '%s drills down and returns to the report on the same message', async cmd => {
    const report = await run(cmd);
    expect(report.text).toContain('Chuyển ví: 1');
    const first = await click(report, 'Xem 22 giao dịch');
    const second = await click(first, 'Trang sau');
    expect(buttons(second).map(b => b.text)).toContain('2/3');
    const last = await click(second, 'Trang sau');
    expect(buttons(last).map(b => b.text)).not.toContain('Trang sau');
    const text = [first, second, last].map(m => m.text).join('\n');
    expect(text).not.toContain('Năm trước');
    expect(new Set(text.match(/^• [a-f0-9]{8} \| /gm)).size).toBe(22);
    expect((await click(last, 'Trang trước')).text).toBe(second.text);
    expect((await click(second, 'Quay lại báo cáo')).text).toBe(report.text);
  },
);

it.each(['/today', '/day 28/02/2026', '/recent', '/search ' + search])(
  '%s navigates through ties without duplicate entries', async cmd => {
    const first = await run(cmd);
    expect(first.text.match(/^• [a-f0-9]{8} \| /gm)).toHaveLength(10);
    const second = await click(first, 'Trang sau');
    const third = await click(second, 'Trang sau');
    const expected = cmd.startsWith('/search') ? 21 : cmd === '/recent' ? 23 : 22;
    expect(new Set([first, second, third].flatMap(m => m.text.match(/^• [a-f0-9]{8} \| /gm) ?? [])).size).toBe(expected);
    expect((await click(second, 'Trang trước')).text).toBe(first.text);
  },
);

it('keeps explicit recent limits and handles long notes in one message', async () => {
  db.sqlite.prepare('UPDATE transactions SET note = ?').run('dài '.repeat(300));
  const first = await run('/recent 12');
  expect(first.text.length).toBeLessThanOrEqual(4096);
  const last = await click(first, 'Trang sau');
  expect(last.text.match(/^• [a-f0-9]{8} \| /gm)).toHaveLength(2);
  expect(buttons(last).map(b => b.text)).not.toContain('Trang sau');
});

it('omits navigation for empty results and uses the Vietnamese edit date', async () => {
  expect(buttons(await run('/month 02/2024'))).toHaveLength(0);
  expect(buttons(await run('/search xyz'))).toHaveLength(0);
  expect(helpPage('5').text).toContain('date=12/12/2026');
});

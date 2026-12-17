import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handleTelegramUpdate, type TelegramUpdate } from '../src/telegram/webhook';
import { managementReply } from '../src/telegram/management';
import { helpPage } from '../src/telegram/help';
import { listBudgetsWithUsage } from '../src/db/budgets';
import { listWallets } from '../src/db/wallets';
import { listCategories } from '../src/db/categories';
import { createTestDb, type MockD1Database } from './helpers/mock-d1';
import type { AppEnv } from '../src/types';
import type { InlineKeyboardButton } from '../src/telegram/client';

let db: MockD1Database;
let id = 0;
const user = { id: 42 };
const bot = { id: 123 };
const token = '123:test';
type Message = { text: string; reply_markup?: { inline_keyboard?: InlineKeyboardButton[][]; force_reply?: boolean } };
const sent: Message[] = [];

beforeEach(() => {
  db = createTestDb();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/sendMessage')) sent.push(JSON.parse(String(init.body)));
    return Response.json({ ok: true, result: { message_id: id } });
  });
});

afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
});

async function run(update: Omit<TelegramUpdate, 'update_id'>) {
  const env: AppEnv = { DB: db, TELEGRAM_CHAT_ID: '42', TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: '', AI: {} as Ai };
  sent.length = 0;
  await handleTelegramUpdate(env, { waitUntil() {} }, { ...update, update_id: ++id });
  expect(sent).toHaveLength(1);
  return sent[0]!;
}

function send(text: string, reply?: Message) {
  return run({ message: { text, chat: user, from: user, message_id: id + 1,
    reply_to_message: reply && { from: bot, message_id: id, text: reply.text } } });
}

async function click(msg: Message, label: string) {
  const button = msg.reply_markup?.inline_keyboard?.flat().find(b => b.text === label);
  expect(button).toBeDefined();
  const prompt = await run({ callback_query: { id: String(id), from: user, data: button!.callback_data,
    message: { chat: user, message_id: id, text: msg.text } } });
  expect(prompt.reply_markup?.force_reply).toBe(true);
  return prompt;
}

it('creates via a button, edits by command and archives a zero-balance wallet', async () => {
  const prompt = await click(await send('/wallet'), 'Thêm ví');
  expect(managementReply({ from: user, text: prompt.text }, token, 'A | CASH')).toBeUndefined();
  await send('Ví riêng | CASH | 500k', prompt);
  expect((await send('/balance')).text).toContain('500.000 đ');
  await send('/wallet archive Ví riêng');
  expect(await listWallets(db)).toHaveLength(1);
  await send('/WALLET@MyBot EDIT Ví riêng | Ví phụ | - | 0');
  const archive = await click(await send('/wallet'), 'Lưu trữ ví');
  expect((await listWallets(db))[0]?.name).toBe('Ví phụ');
  await send('Ví phụ', archive);
  expect(await listWallets(db)).toHaveLength(0);
});

it('uses the same category handlers for commands and replies', async () => {
  await send('/category add EXPENSE | Thử nghiệm');
  const list = await send('/category');
  expect(list.text).toContain('Thử nghiệm');
  await send('Thử nghiệm | EXPENSE', await click(list, 'Lưu trữ danh mục'));
  expect((await listCategories(db)).some(c => c.name === 'Thử nghiệm')).toBe(false);
});

it('preserves the selected month and distinguishes the overall and category budgets', async () => {
  const month = '2025-01';
  const budgets = () => listBudgetsWithUsage(db, month);
  await send('/category add EXPENSE | Thử nghiệm');
  const prompt = await click(await send('/budget 01/2025'), 'Đặt ngân sách');
  await send('3tr | Thử nghiệm', prompt);
  await send('/budget set 10tr | 01/2025');
  expect(await budgets()).toHaveLength(2);
  const remove = await click(await send('/budget 01/2025'), 'Xóa ngân sách');
  expect(await budgets()).toHaveLength(2);
  await send('Thử nghiệm', remove);
  expect((await budgets()).map(b => b.amount)).toEqual([10000000]);
  await send('/budget delete 01/2025');
  expect(await budgets()).toHaveLength(0);
});

it('rejects old command names and implicit writes, including attempts to remove a budget', async () => {
  await send('/wallet add Tiền mặt | CASH');
  await send('/budget set 5tr');
  for (const cmd of ['/wallets', '/wallet_edit Tiền mặt | A', '/wallet_archive Tiền mặt',
    '/categories', '/cat_add EXPENSE | A', '/cat_archive A', '/budgets', '/budget_delete']) {
    expect((await send(cmd)).text).toContain('Không nhận diện');
  }
  expect((await send('/wallet A | CASH')).text).toContain('/wallet add');
  expect((await send('/budget 9tr')).text).toContain('/budget set');
  expect((await send('/budget delete')).text).toContain('Cú pháp');
  expect((await send('/budget')).text).toContain('5.000.000 đ');
  expect((await listWallets(db)).map(w => w.name)).toEqual(['Tiền mặt']);
  expect(helpPage('start').text).toContain('/wallet add');
  expect(helpPage('2').text).toContain('/category archive');
  expect(helpPage('3').text).toContain('/budget set');
});

it('sets a default wallet via command or button and prioritizes it in listWallets', async () => {
  await send('/wallet add ACB | BANK | 1tr');
  await send('/wallet add Tiền mặt | CASH | 500k');
  expect((await listWallets(db)).map(w => w.name)).toEqual(['ACB', 'Tiền mặt']);

  const prompt = await click(await send('/wallet'), 'Ví mặc định');
  const confirm = await send('Tiền mặt', prompt);
  expect(confirm.text).toContain('Đã đặt ví mặc định: Tiền mặt');
  expect((await listWallets(db)).map(w => w.name)).toEqual(['Tiền mặt', 'ACB']);

  const balance = await send('/balance');
  expect(balance.text).toContain('• Tiền mặt* (Tiền mặt): 500.000 đ');
});

it('lets the user pick a wallet first when clicking Sửa ví', async () => {
  await send('/wallet add VCB | BANK | 1tr');
  const walletMsg = await send('/wallet');
  const editBtn = walletMsg.reply_markup?.inline_keyboard?.flat().find(b => b.text === 'Sửa ví');
  expect(editBtn).toBeDefined();

  const picker = await run({
    callback_query: {
      id: String(id),
      from: user,
      data: editBtn!.callback_data,
      message: { chat: user, message_id: id, text: walletMsg.text },
    },
  });
  expect(picker.text).toBe('Chọn ví cần sửa');

  const prompt = await click(picker, 'VCB');
  expect(prompt.text).toContain('Sửa ví: VCB');
  const updated = await send('VCB chính | - | 2tr', prompt);
  expect(updated.text).toContain('Đã cập nhật ví VCB chính (Bank)');
  expect((await listWallets(db))[0]).toMatchObject({ name: 'VCB chính', openingBalance: 2_000_000 });
});

it('reads balances and the default wallet in one query, including archived value only in the total', async () => {
  await send('/wallet add A | CASH | 100k');
  await send('/wallet add B | CASH | 200k');
  await send('/wallet add C | CASH | 300k');
  await send('/wallet default B');
  db.sqlite.exec("UPDATE wallets SET is_archived = 1 WHERE name = 'C'");
  const prepare = vi.spyOn(db, 'prepare');
  for (const command of ['/balance@MyBot', '/wallet']) {
    prepare.mockClear();
    const { text } = await send(command);
    expect(text).toContain('• B* ');
    expect(text).not.toContain('• C');
    expect(text).toContain('Tổng tài sản: 600.000 đ (đã gồm ví lưu trữ còn số dư)');
    expect(prepare.mock.calls.filter(([sql]) => /^\s*SELECT/i.test(sql))).toHaveLength(1);
  }
  db.sqlite.exec("UPDATE wallets SET is_archived = 1 WHERE name = 'B'");
  expect((await send('/balance')).text).toContain('• A (Tiền mặt): 100.000 đ');
  prepare.mockRestore();
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createTestDb, type MockD1Database } from './helpers/mock-d1';
import { createWallet } from '../src/db/wallets';
import { listCategories } from '../src/db/categories';
import { createTransactionsBatch } from '../src/db/transactions';
import { handleTelegramUpdate, type TelegramUpdate } from '../src/telegram/webhook';
import type { InlineKeyboardButton } from '../src/telegram/client';
import type { AppEnv } from '../src/types';

let db: MockD1Database;
const user = { id: 42 };
const run = vi.fn();
const today = '2026-12-13';
let id = 0;
let contextFlag: string | undefined;
let walletId: string;
type Message = { text: string; reply_markup?: { inline_keyboard: InlineKeyboardButton[][] } };
const sent: Message[] = [];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(today + 'T10:00:00Z'));
  contextFlag = 'true';
  db = createTestDb();
  walletId = (await createWallet(db, {
    name: 'Tiền mặt', type: 'CASH', openingBalance: 0, openedOn: '2026-01-01',
  })).id;
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ ok: true, result: { message_id: 99 + sent.length } });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  run.mockReset();
  db.close();
  sent.length = 0;
});

async function update(payload: Omit<TelegramUpdate, 'update_id'>) {
  const env: AppEnv = { AI_CONTEXT_ENABLED: contextFlag, DB: db, AI: { run } as unknown as Ai, TELEGRAM_BOT_TOKEN: 'fake',
    TELEGRAM_CHAT_ID: '42', TELEGRAM_WEBHOOK_SECRET: '' };
  const tasks: Promise<unknown>[] = [];
  await handleTelegramUpdate(env, { waitUntil: p => tasks.push(p) }, { update_id: ++id, ...payload });
  await Promise.all(tasks);
  return sent.at(-1)!;
}

function send(text: string, reply = false) {
  return update({ message: { chat: user, from: user, message_id: id + 1, text,
    reply_to_message: reply ? { message_id: 100 } : undefined } });
}

function click(msg: Message, label: string) {
  const button = msg.reply_markup?.inline_keyboard.flat().find(b => b.text === label);
  expect(button).toBeDefined();
  return update({ callback_query: { id: String(id), from: user, data: button!.callback_data,
    message: { chat: user, message_id: 100 } } });
}

const rows = () => db.sqlite.prepare('SELECT * FROM transactions').all();
const pending = () => db.sqlite.prepare('SELECT action_type FROM telegram_pending_actions').all();

it('forces /add, strips the bot name, preserves line breaks and only saves after confirmation', async () => {
  run.mockRejectedValue(new Error('quota'));
  expect((await send('/add')).text).toContain('/add Tiền ăn 40k');
  expect(run).not.toHaveBeenCalled();
  const preview = await send('/add@MyBot Tiền ăn 40k.\nPhở 45k');
  expect(run).toHaveBeenCalledTimes(1);
  expect(run.mock.calls[0]![1].messages[1].content).toBe('Tiền ăn 40k.\nPhở 45k');
  expect(preview.text).toContain('Xác nhận 2 giao dịch');
  expect(rows()).toHaveLength(0);
  await click(preview, 'Lưu tất cả (2)');
  expect(rows()).toHaveLength(2);
});

it.each([
  'Hôm qua tôi có tiêu 40k tiền ăn không?',
  'Tháng này nếu tiêu thêm 2tr thì sao',
  'Sao tháng này tôi tiêu tận 5tr tiền ăn vậy',
  'thang nay chi bao nhieu',
  'So sánh chi tiêu với tuần trước',
  '/ask Tiền ăn 40k',
])('answers without a draft or classifier for %s', async text => {
  run.mockResolvedValueOnce({ response: JSON.stringify({
    operation: 'SUMMARY', fromDate: '2026-12-01', toDate: today,
  }) }).mockResolvedValueOnce({ response: 'Kết quả phân tích' });
  expect((await send(text)).text).toContain('Kết quả phân tích');
  expect(run).toHaveBeenCalledTimes(2);
  expect(JSON.parse(run.mock.calls[0]![1].messages[1].content).question).toBe(text.replace(/^\/ask /, ''));
  expect(JSON.parse(run.mock.calls[1]![1].messages[1].content).facts).toContain('Chi tiêu: 0 đ');
  expect(pending()).toHaveLength(0);
  expect(rows()).toHaveLength(0);
});

it('sends the full day total even when the recent list is truncated', async () => {
  const categoryId = (await listCategories(db, { type: 'EXPENSE' }))[0]!.id;
  await createTransactionsBatch(db, Array.from({ length: 30 }, () => ({
    categoryId, walletId, amount: 100, type: 'EXPENSE', date: today,
  })), today);
  run.mockResolvedValueOnce({ response: JSON.stringify({
    operation: 'SUM', type: 'EXPENSE', fromDate: today, toDate: today,
  }) }).mockResolvedValueOnce({ response: 'Hôm nay bạn đã chi tổng cộng 3.000 đ cho 30 giao dịch.' });
  const reply = (await send('Hôm nay mình tiêu hết bao nhiêu rồi?')).text;
  expect(reply).toBe('Hôm nay bạn đã chi tổng cộng 3.000 đ cho 30 giao dịch.');
  const facts = JSON.parse(run.mock.calls[1]![1].messages[1].content).facts;
  expect(facts).toContain('Tổng: 3.000 đ');
  expect(facts).toContain('Số giao dịch: 30');
  expect(run).toHaveBeenCalledTimes(2);
});

it('keeps relative dates and prioritizes a reply over classification during quota failure', async () => {
  run.mockRejectedValue(new Error('quota'));
  const msg = await send('Thứ ba tuần trước mua đồ 40k');
  expect(msg.text).toContain('01/12/2026');
  expect(msg.text).toContain('-40.000');
  await send('55k', true);
  expect(run).toHaveBeenCalledTimes(2);
  expect(sent.at(-2)!.text).toContain('-55.000');
  expect(pending()).toHaveLength(1);
  expect(rows()).toHaveLength(0);
});

it('classifies unclear text with only the input, then calls the analyst', async () => {
  run.mockResolvedValueOnce({ choices: [{ message: { content: 'ASK' } }] })
    .mockResolvedValueOnce({ response: JSON.stringify({
      operation: 'SUMMARY', fromDate: '2026-12-01', toDate: today,
    }) }).mockResolvedValueOnce({ response: 'Báo cáo' });
  expect((await send('Chuyện tiền nong tháng này')).text).toContain('Báo cáo');
  expect(run.mock.calls[0]![1].messages[1].content).toBe('Chuyện tiền nong tháng này');
  expect(run).toHaveBeenCalledTimes(3);
  expect(pending()).toHaveLength(0);
});

it('asks on classifier failure, consumes the choice once and does not auto-save', async () => {
  run.mockRejectedValue(new Error('quota'));
  const msg = await send('40k');
  expect(msg.text).toContain('Bạn muốn ghi giao dịch');
  const preview = await click(msg, 'Ghi giao dịch');
  expect(preview.text).toContain('Xác nhận giao dịch');
  expect((await click(msg, 'Hỏi về sổ')).text).toContain('đã được xử lý');
  expect(pending()).toEqual([{ action_type: 'CREATE_TRANSACTION' }]);
  expect(rows()).toHaveLength(0);
});

it('handles unknown model output and does not turn failed analysis into a draft', async () => {
  run.mockResolvedValueOnce({ response: 'invalid' }).mockRejectedValue(new Error('quota'));
  const msg = await send('40k');
  expect((await click(msg, 'Hỏi về sổ')).text).toContain('chưa thể phân tích');
  expect(pending()).toHaveLength(0);
  expect(rows()).toHaveLength(0);
});

it('expires the choice after 15 minutes', async () => {
  run.mockResolvedValue({ response: 'UNKNOWN' });
  const msg = await send('40k');
  vi.setSystemTime(Date.now() + 16 * 60000);
  expect((await click(msg, 'Ghi giao dịch')).text).toContain('hết hạn');
  expect(run).toHaveBeenCalledTimes(1);
});

it('bypasses question detection on explicit /add', async () => {
  run.mockRejectedValue(new Error('quota'));
  expect((await send('/add Tiền ăn 40k?')).text).toContain('Xác nhận giao dịch');
  expect(run).toHaveBeenCalledTimes(1);
  expect(run.mock.calls[0]![1].messages[1].content).toBe('Tiền ăn 40k?');
  expect(rows()).toHaveLength(0);
});

it('accepts the ADD classification and keeps the confirmation step', async () => {
  run.mockResolvedValueOnce({ response: 'ADD' }).mockRejectedValueOnce(new Error('quota'));
  const preview = await send('40k');
  expect(preview.text).toContain('Xác nhận giao dịch');
  expect(run).toHaveBeenCalledTimes(2);
  expect(rows()).toHaveLength(0);
});

it('treats paying an overdue fee as a transaction draft rather than a debt question', async () => {
  run.mockRejectedValue(new Error('quota'));
  const preview = await send('Đã trả phí quá hạn 50k');
  expect(preview.text).toContain('Xác nhận giao dịch');
  expect(preview.text).toContain('50.000 đ');
  expect(rows()).toHaveLength(0);
});

const expensePlan = {
  operation: 'SUM', type: 'EXPENSE', category: 'Ăn uống', fromDate: '2026-12-01', toDate: today,
};
function planAnswer(plan: unknown) {
  run.mockResolvedValueOnce({ response: JSON.stringify(plan) })
    .mockResolvedValueOnce({ response: 'Đã tra cứu' });
}

it('uses the replied answer even after an unrelated question and a transaction draft', async () => {
  planAnswer(expensePlan);
  await send('Tháng này ăn uống hết bao nhiêu?');
  run.mockRejectedValueOnce(new Error('quota'));
  await send('/add xăng 50k');
  planAnswer({ operation: 'BALANCE', wallet: 'Tiền mặt' });
  await send('/ask Số dư ví Tiền mặt?');
  expect(JSON.parse(run.mock.calls[3]![1].messages[1].content).previousQueries).toBeUndefined();
  planAnswer({ ...expensePlan, fromDate: '2026-11-01', toDate: '2026-11-30' });
  await send('/ask Còn tháng trước?', true);
  expect(JSON.parse(run.mock.calls[5]![1].messages[1].content).previousQueries).toEqual([expensePlan]);
  expect(rows()).toHaveLength(0);
});

it('expires implicit context after five minutes and explicit replies after seven days', async () => {
  planAnswer(expensePlan);
  await send('/ask Chi ăn uống?');
  vi.setSystemTime(Date.now() + 300_000);
  expect((await send('Còn tháng trước?')).text).toContain('Reply');
  planAnswer(expensePlan);
  await send('Còn tháng trước?', true);
  expect(JSON.parse(run.mock.calls[2]![1].messages[1].content).previousQueries).toEqual([expensePlan]);
  vi.setSystemTime(Date.now() + 7 * 86400_000);
  expect((await send('Còn tháng trước?', true)).text).toContain('Reply');
  expect(run).toHaveBeenCalledTimes(4);
});

it('keeps recent analysis across a draft, never guesses a missing Reply target', async () => {
  planAnswer(expensePlan);
  await send('/ask Tiền ăn tháng này?');
  run.mockRejectedValueOnce(new Error('quota'));
  await send('/add xăng 50k');
  const msg = await update({ message: { chat: user, from: user, message_id: 456,
    text: 'Còn tháng trước?', reply_to_message: { message_id: 999 } } });
  expect(msg.text).toContain('Reply');
  planAnswer(expensePlan);
  await send('Trung bình mỗi ngày bao nhiêu?');
  expect(JSON.parse(run.mock.calls[3]![1].messages[1].content).previousQueries).toEqual([expensePlan]);
  expect(run).toHaveBeenCalledTimes(5);
});

it.each(['false', undefined, 'invalid'])('skips history reads and writes with flag %s', async flag => {
  planAnswer(expensePlan);
  await send('/ask Tiền ăn tháng này?');
  contextFlag = flag;
  const prepare = vi.spyOn(db, 'prepare');
  for (const text of ['/ask Còn tháng trước?', 'Còn tháng trước?']) {
    planAnswer(expensePlan);
    await send(text, true);
    const messages = run.mock.calls.at(-2)![1].messages;
    expect(JSON.parse(messages[1].content).previousQueries).toBeUndefined();
    expect(messages[0].content).not.toContain('previousQueries');
  }
  expect(prepare.mock.calls.some(([sql]) => sql.includes('telegram_analysis_context'))).toBe(false);
  prepare.mockRestore();
});

// Bundle with esbuild for Node. SQLite runs in-process, unlike remote D1.
import { createTestDb } from '../tests/helpers/mock-d1';
import { createWallet } from '../src/db/wallets';
import { createPendingAction, findPendingActionByMessageId } from '../src/db/pending';
import { messageEntities } from '../src/telegram/client';
import { answerFinanceQuestion } from '../src/ai/analyst';
import { fallbackParseTransaction } from '../src/ai/parser';
import { listCategories } from '../src/db/categories';
import assert from 'node:assert/strict';

const db = createTestDb();
const today = '2026-12-17';
const wallet = await createWallet(db, { name: 'Ví', type: 'CASH', openingBalance: 0, openedOn: today });
const categories = await listCategories(db);
const balance = { operation: 'BALANCE' };
async function ask(multi: boolean) {
  const replies = multi ? [{ ...balance, continue: true }, { operation: 'TREND' }] : [balance];
  const ai = { run: async () => ({ response: replies.length ? JSON.stringify(replies.shift()) : '' }) } as unknown as Ai;
  const result = await answerFinanceQuestion(db, ai, 'Số dư?', today);
  assert.ok(result.includes('Tổng tài sản') && (!multi || result.includes('Xu hướng')));
}

async function measure(label: string, run: () => unknown, count = 200) {
  const samples = [];
  for (let i = 0; i < 30; i++) await run();
  for (let round = 0; round < 7; round++) {
    const start = process.cpuUsage();
    for (let i = 0; i < count; i++) await run();
    const { user, system } = process.cpuUsage(start);
    samples.push((user + system) / count);
  }
  console.log(label, samples.sort((a,b) => a-b)[3]!.toFixed(2), 'us/op');
}

const report = 'Chi tiêu theo danh mục\n' + '• Ăn uống 150.000 đ\n'.repeat(120);
await measure('short reply', () => messageEntities('Bạn chưa có khoản chi nào.'), 5000);
await measure('long report', () => messageEntities(report));
await measure('draft', () => fallbackParseTransaction('Hôm qua mua sách 50k', [wallet], categories, today), 1000);
for (let i = 0; i < 20; i++) {
  await createPendingAction(db, '1', 'CREATE_TRANSACTION', { previewMessageId: i+1, note: 'a'.repeat(2000) });
}
await measure('reply miss', () => findPendingActionByMessageId(db, '1', 99));
await measure('two steps', () => ask(true));
const insert = db.sqlite.prepare("INSERT INTO debts(id, direction, person, amount, wallet_id, created_at, updated_at) VALUES (?, 'LENT', 'An', 10000, ?, ?, ?)");
for (let i = 0; i < 1000; i++) insert.run(String(i), wallet.id, today, today);
await measure('balance 1000 debts', () => ask(false), 40);
db.close();

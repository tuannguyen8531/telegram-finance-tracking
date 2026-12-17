// Local HTTP handler with in-memory SQLite, fake AI and Telegram. No network.
import assert from 'node:assert/strict';
import worker from '../src/index';
import { createTestDb } from '../tests/helpers/mock-d1';
import { createWallet } from '../src/db/wallets';
import type { AppEnv } from '../src/types';

const db = createTestDb();
for (let i = 0; i < 4; i++) {
  await createWallet(db, { name: 'Ví ' + i, type: 'CASH', openingBalance: 100000, openedOn: '2025-01-01' });
}
let id = 0;
let reply = '';
let aiCalls = 0;
const env = {
  DB: db, TELEGRAM_CHAT_ID: '42', TELEGRAM_BOT_TOKEN: 'fake', TELEGRAM_WEBHOOK_SECRET: 'test',
  AI: { run: async () => ({ response: ++aiCalls % 2 ? '{"operation":"BALANCE"}' : 'Tổng tài sản: 400.000 đ' }) } as unknown as Ai,
} as AppEnv;
globalThis.fetch = async (_url, init) => {
  reply = JSON.parse(String(init?.body)).text;
  return Response.json({ ok: true, result: { message_id: id } });
};
const print = console.log;
console.log = () => {};
const user = { id: 42 };
async function send(text: string) {
  reply = '';
  const request = new Request('https://local.test/telegram/webhook', {
    method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 'test' },
    body: JSON.stringify({ update_id: ++id, message: { message_id: id, from: user, chat: user, text } }),
  });
  const response = await worker.fetch(request, env, { waitUntil() {} } as ExecutionContext);
  assert.equal(response.status, 200);
  assert.match(reply, /Tổng tài sản: 400\.000 đ/);
}
for (const text of ['/balance', '/ask Tổng tài sản hiện tại là bao nhiêu?']) {
  const samples = [];
  for (let i = 0; i < 30; i++) await send(text);
  for (let i = 0; i < 7; i++) {
    const start = process.cpuUsage();
    for (let j = 0; j < 100; j++) await send(text);
    const { user, system } = process.cpuUsage(start);
    samples.push((user + system) / 100);
  }
  print(text.split(' ')[0], samples.sort((a, b) => a - b)[3]!.toFixed(2), 'us/op');
}
assert.equal(aiCalls, 1460);
db.close();

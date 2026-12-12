import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createBackup, verifyBackup } from '../scripts/backup-lib.mjs';

let dir;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'finance-backup-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('keeps older copies and removes partial exports', () => {
  const save = text => createBackup(dir, file => writeFileSync(file, text));
  const first = save('first');
  expect(save('second')).not.toEqual(first);
  expect(readFileSync(first, 'utf8')).toBe('first');
  expect(() => save('')).toThrow('Empty export');
  expect(() => createBackup(dir, file => {
    writeFileSync(file, 'partial');
    throw new Error('interrupted');
  })).toThrow('interrupted');
  expect(readdirSync(dir)).toHaveLength(2);
});

it('rejects empty, truncated and modified files before import', async () => {
  const file = createBackup(dir, f => writeFileSync(f, 'SELECT 1;'));
  for (const text of ['', 'SELECT', 'SELECT 2;']) {
    writeFileSync(file, text);
    await expect(verifyBackup(file)).rejects.toThrow(text ? 'SHA-256' : 'Empty');
  }
});

it('restores a ledger into ephemeral D1 and reconciles transfers, deleted rows, budgets and debt', async () => {
  const schema = readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()
    .map(f => readFileSync(join('migrations', f), 'utf8')).join('\n');
  const sql = schema + `
    INSERT INTO wallets VALUES ('a','Cash','CASH',1000,'2026-01-01',0,'x','x'),
      ('b','Bank','BANK',0,'2026-01-01',0,'x','x');
    INSERT INTO transactions VALUES
      ('t','2026-01-02','TRANSFER',300,'a','b',NULL,'Transfer','x','x',NULL,1),
      ('d','2026-01-02','EXPENSE',20,'a',NULL,'10000000-0000-4000-8000-000000000005','Deleted','x','x','x',2),
      ('s','2026-01-02','EXPENSE',50,'b',NULL,'10000000-0000-4000-8000-000000000005','Debt','x','x',NULL,1);
    INSERT INTO debts VALUES ('debt','BORROWED','Test',50,'b','',NULL,'SETTLED','x','s','x','x');
    INSERT INTO budgets VALUES ('budget','2026-01',NULL,500,'x','x',NULL,1);
    INSERT INTO recurring_rules VALUES ('r','Rent','EXPENSE',42,'a',NULL,'10000000-0000-4000-8000-000000000005',1,'',1,NULL,'x','x');
  `;
  const file = createBackup(dir, f => writeFileSync(f, sql));
  const report = await verifyBackup(file);
  expect(report.counts).toEqual({ wallets: 2, categories: 13, transactions: 3, budgets: 1,
    settings: 4, debts: 1, recurring_rules: 1, quick_templates: 0,
    telegram_pending_actions: 0, telegram_processed_updates: 0 });
  expect(report.balances).toEqual([{ id: 'a', balance: 700 }, { id: 'b', balance: 250 }]);
  expect(report.total).toBe(950);
  expect(report.budgets).toEqual([{ id: 'budget', amount: 500, spent: 50 }]);
}, 20000);

it('rejects a matching checksum for a dump without the application schema', async () => {
  const file = createBackup(dir, f => writeFileSync(f, 'CREATE TABLE unrelated(id INTEGER);'));
  await expect(verifyBackup(file)).rejects.toThrow(/settings/);
}, 20000);

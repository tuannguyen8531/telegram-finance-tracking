import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler';

const tables = [
  'wallets', 'categories', 'transactions', 'budgets', 'settings', 'debts',
  'recurring_rules', 'quick_templates', 'telegram_pending_actions', 'telegram_processed_updates',
];

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function createBackup(directory, exportSql) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replaceAll(':', '-');
  const temp = mkdtempSync(join(directory, '.export-'));
  const file = join(temp, 'database.sql');
  const target = join(directory, `finance-${stamp}-${temp.slice(-6)}`);
  try {
    exportSql(file);
    chmodSync(file, 0o600);
    const bytes = readFileSync(file);
    if (!bytes.length) throw new Error('Empty export.');
    writeFileSync(file + '.sha256', digest(bytes) + '\n', { mode: 0o600 });
    // Publish both files together, on the same filesystem.
    renameSync(temp, target);
    return join(target, 'database.sql');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export async function verifyBackup(file) {
  const bytes = readFileSync(file);
  if (!bytes.length) throw new Error('Empty backup.');
  if (readFileSync(file + '.sha256', 'utf8').trim() !== digest(bytes)) {
    throw new Error('SHA-256 mismatch.');
  }

  // Never load the app config, remote bindings or the development database.
  const proxy = await getPlatformProxy({ configPath: 'tests/wrangler.jsonc', persist: false });
  try {
    const db = proxy.env.DB;
    const statements = unstable_splitSqlQuery(bytes.toString('utf8'));
    // Use one transaction so deferred foreign keys can reference later tables.
    await db.batch(statements.map(sql => db.prepare(sql)));
    const integrity = await db.prepare('PRAGMA quick_check').first('quick_check');
    const fk = await db.prepare('PRAGMA foreign_key_check').first();
    if (integrity !== 'ok' || fk) throw new Error('Integrity check failed.');
    const version = await db.prepare("SELECT value FROM settings WHERE key='schemaVersion'").first('value');
    if (version !== '1') throw new Error('Unsupported schema.');
    const counts = {};
    for (const table of tables) {
      counts[table] = await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first('n');
    }
    const broken = await db.prepare(`SELECT 1 FROM debts d LEFT JOIN transactions t ON t.id=d.settled_tx_id
      WHERE d.status='SETTLED' AND (t.id IS NULL OR t.wallet_id<>d.wallet_id OR t.amount<>d.amount
        OR t.type<>CASE d.direction WHEN 'LENT' THEN 'INCOME' ELSE 'EXPENSE' END) LIMIT 1`).first();
    if (broken) throw new Error('Invalid settlement.');
    const balances = await db.prepare(`SELECT w.id, w.opening_balance + COALESCE(SUM(CASE
      WHEN t.to_wallet_id=w.id OR t.type='INCOME' THEN t.amount ELSE -t.amount END),0) AS balance
      FROM wallets w LEFT JOIN transactions t ON t.deleted_at IS NULL
        AND (t.wallet_id=w.id OR t.to_wallet_id=w.id) GROUP BY w.id`).all();
    const budgets = await db.prepare(`SELECT b.id, b.amount, COALESCE(SUM(t.amount),0) AS spent
      FROM budgets b LEFT JOIN transactions t ON t.type='EXPENSE' AND t.deleted_at IS NULL
        AND substr(t.date,1,7)=b.month AND (b.category_id IS NULL OR b.category_id=t.category_id)
      WHERE b.deleted_at IS NULL GROUP BY b.id`).all();
    return { counts, balances: balances.results, budgets: budgets.results,
      total: balances.results.reduce((sum, row) => sum + row.balance, 0) };
  } finally {
    await proxy.dispose();
  }
}

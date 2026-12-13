import type { TransactionType } from '../types';
import { AppError } from '../errors';
import { normalizeVietnamese } from '../utils/format';

export interface DateRange {
  fromDate: string;
  toDate: string;
}

export interface TransactionQuery extends DateRange {
  operation: 'SUM' | 'COUNT' | 'MAX' | 'MIN' | 'AVG';
  type: TransactionType;
  categoryIds?: string[];
  walletId?: string;
  keyword?: string;
  amount?: number;
}

// SQLite lower() only folds ASCII. D1 limits LIKE/GLOB pattern length, so
// fold just the Vietnamese letter families in the keyword and use literal INSTR.
// Only characters in this constant table enter the SQL. The keyword stays bound.
const vowels: Record<string, string> = {
  a: 'aàáảãạăằắẳẵặâầấẩẫậ', e: 'eèéẻẽẹêềếểễệ', i: 'iìíỉĩị',
  o: 'oòóỏõọôồốổỗộơờớởỡợ', u: 'uùúủũụưừứửữự', y: 'yỳýỷỹỵ', d: 'dđ',
};

function noteFilter(keyword: string): string {
  const stages = ['s0(v) AS (SELECT lower(t.note))'];
  for (const [base, letters] of Object.entries(vowels)) {
    if (!keyword.includes(base)) continue;
    // Short stages keep the SQLite parser stack bounded even for long keywords.
    const accented = letters.slice(1);
    for (const group of [accented, accented.toUpperCase()]) {
      let expr = 'v';
      for (const c of group) expr = `replace(${expr}, '${c}', '${base}')`;
      stages.push(`s${stages.length}(v) AS (SELECT ${expr} FROM s${stages.length - 1})`);
    }
  }
  return `(WITH ${stages.join(', ')} SELECT instr(v, ?) FROM s${stages.length - 1}) > 0`;
}

export interface Metric {
  value: number | null;
  count?: number;
  total?: number;
  item?: { date: string; note: string; category: string; wallet: string; destination: string | null };
}

export async function transactionMetric(db: D1Database, q: TransactionQuery): Promise<Metric> {
  const conditions = ['t.deleted_at IS NULL', 't.type = ?', 't.date BETWEEN ? AND ?'];
  const values: (string | number)[] = [q.type, q.fromDate, q.toDate];
  if (q.categoryIds) {
    conditions.push('t.category_id IN (SELECT value FROM json_each(?))');
    values.push(JSON.stringify(q.categoryIds));
  }
  if (q.walletId) {
    conditions.push('(t.wallet_id = ? OR t.to_wallet_id = ?)');
    values.push(q.walletId, q.walletId);
  }
  if (q.keyword) {
    const keyword = normalizeVietnamese(q.keyword);
    conditions.push(noteFilter(keyword));
    values.push(keyword);
  }
  if (q.amount !== undefined) {
    conditions.push('t.amount = ?');
    values.push(q.amount);
  }
  const where = conditions.join(' AND ');
  if (q.operation === 'MAX' || q.operation === 'MIN') {
    const order = q.operation === 'MAX' ? 'DESC' : 'ASC';
    const row = await db.prepare(`SELECT t.amount, t.date, substr(t.note, 1, 120) AS note,
        COALESCE(c.name, '') AS category, w.name AS wallet, dest.name AS destination
      FROM transactions t JOIN wallets w ON w.id = t.wallet_id
      LEFT JOIN wallets dest ON dest.id = t.to_wallet_id
      LEFT JOIN categories c ON c.id = t.category_id
      WHERE ${where} ORDER BY t.amount ${order}, t.date DESC, t.created_at DESC, t.id DESC LIMIT 1`)
      .bind(...values).first<NonNullable<Metric['item']> & { amount: number }>();
    if (!row) return { value: null };
    const { amount, ...item } = row;
    return { value: amount, item };
  }

  const expression = {
    SUM: 'COALESCE(SUM(t.amount), 0)',
    COUNT: 'COUNT(*)',
    AVG: 'ROUND(AVG(t.amount))',
  }[q.operation];
  const row = await db.prepare(
    `SELECT ${expression} AS value, COUNT(*) AS count, COALESCE(SUM(t.amount), 0) AS total FROM transactions t WHERE ${where}`,
  ).bind(...values).first<{ value: number | null; count: number; total: number }>();
  if (
    !row
    || (row.value !== null && !Number.isSafeInteger(row.value))
    || !Number.isSafeInteger(row.count)
    || !Number.isSafeInteger(row.total)
  ) {
    throw new AppError('STORAGE_ERROR', 'Không thể xác định kết quả chính xác cho khoảng thời gian này.');
  }
  return row;
}

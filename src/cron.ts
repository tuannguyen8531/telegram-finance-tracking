import { pruneAnalysisContext } from './db/analysis-context';
import { transactionList, budgetText, warnBudget, summaryText } from './telegram/messages';
import { listBudgetsWithUsage } from './db/budgets';
import { pruneExpiredPendingActions, pruneOldProcessedUpdates } from './db/pending';
import { processDueRecurringRules } from './db/recurring';
import { getSetting, getTimezone, setSetting } from './db/settings';
import { getPeriodSummary, listTransactions } from './db/transactions';
import { TelegramClient } from './telegram/client';
import type { AppEnv } from './types';
import {
  formatDisplayDate,
  formatDisplayMonth,
  shiftDays,
  todayInTimezone,
} from './utils/datetime';
import { buildCsv, formatVnd } from './utils/format';

function getPreviousMonth(yyyyMm: string): string {
  const year = Number(yyyyMm.slice(0, 4));
  const month = Number(yyyyMm.slice(5, 7));
  if (month === 1) {
    return `${year - 1}-12`;
  }
  return `${year}-${String(month - 1).padStart(2, '0')}`;
}

export async function runDailyCron(env: AppEnv, overrideToday?: string): Promise<void> {
  const tz = await getTimezone(env.DB);
  const today = overrideToday ?? todayInTimezone(tz);
  const chatId = (env.TELEGRAM_CHAT_ID || env.TELEGRAM_ALLOWED_USER_ID || '').trim();
  const tg = env.TELEGRAM_BOT_TOKEN ? new TelegramClient(env.TELEGRAM_BOT_TOKEN) : null;

  // 1. Run due monthly recurring rules
  const { created, skipped } = await processDueRecurringRules(env.DB, today);

  if (tg && chatId && (created.length > 0 || skipped.length > 0)) {
    const lines: string[] = [];

    if (created.length > 0) {
      lines.push(`Đã lưu ${created.length} giao dịch định kỳ`, '',
        transactionList(created.map(({ rule, transaction }) => ({ ...rule, ...transaction }))));

      // Check budget alerts for any EXPENSE created
      const expenseCats = new Set(
        created
          .filter((item) => item.transaction.type === 'EXPENSE' && item.transaction.categoryId)
          .map((item) => item.transaction.categoryId),
      );
      if (expenseCats.size > 0) {
        const currentMonth = today.slice(0, 7);
        const budgets = await listBudgetsWithUsage(env.DB, currentMonth);
        const warnings = budgets
          .filter(
            (b) =>
              (!b.categoryId || expenseCats.has(b.categoryId)) &&
              warnBudget(b),
          )
          .map((b) => budgetText(b, true));
        if (warnings.length > 0) {
          lines.push('', ...warnings);
        }
      }
    }

    if (skipped.length > 0) {
      if (lines.length > 0) lines.push('');
      lines.push('Giao dịch định kỳ chưa thể ghi');
      for (const { rule, reason } of skipped) {
        lines.push(`• ${rule.name}: ${reason}`);
      }
    }

    if (lines.length) await tg.sendMessage(chatId, lines.join('\n'));
  }

  // 2. Auto monthly summary + CSV backup on days 1..3 for the previous month (once per month)
  const dayNum = Number(today.slice(8, 10));
  if (tg && chatId && dayNum >= 1 && dayNum <= 3) {
    const prevMonth = getPreviousMonth(today.slice(0, 7));
    const lastBackup = await getSetting(env.DB, 'lastMonthlyBackupMonth');

    if (lastBackup !== prevMonth) {
      const txs = await listTransactions(env.DB, { month: prevMonth, limit: 5000 });
      let backupSent = true;

      if (txs.length > 0) {
        const summary = await getPeriodSummary(env.DB, { month: prevMonth });
        await tg.sendMessage(chatId, summaryText(`tháng ${formatDisplayMonth(prevMonth)}`, summary));

        const headers = [
          'id',
          'date',
          'type',
          'amount',
          'wallet',
          'toWallet',
          'category',
          'note',
          'createdAt',
          'revision',
        ];
        const rows = txs.map((t) => [
          t.id,
          t.date,
          t.type,
          t.amount,
          t.walletName,
          t.toWalletName,
          t.categoryName,
          t.note,
          t.createdAt,
          t.revision,
        ]);
        const csv = buildCsv(headers, rows);
        backupSent = await tg.sendDocument(
          chatId,
          `finance-backup-${prevMonth}.csv`,
          csv,
          `Sao lưu tự động tháng ${formatDisplayMonth(prevMonth)} (${txs.length} giao dịch)`,
        );
      }

      if (backupSent) {
        await setSetting(env.DB, 'lastMonthlyBackupMonth', prevMonth);
      }
    }
  }

  // 3. Cleanup expired pending confirmations and old webhook deduplication rows (> 30 days)
  await Promise.all([
    pruneExpiredPendingActions(env.DB),
    pruneAnalysisContext(env.DB),
    pruneOldProcessedUpdates(env.DB, 30),
  ]);
}

/**
 * Evening cron (22:00 Asia/Ho_Chi_Minh = 15:00 UTC):
 * 1. Sends a gentle reminder if no transaction was logged today.
 * 2. On Sundays, sends a weekly spending summary comparing against the previous week
 *    plus early budget warnings (>= 80% used).
 */
export async function runEveningCron(env: AppEnv, overrideToday?: string): Promise<void> {
  const tz = await getTimezone(env.DB);
  const today = overrideToday ?? todayInTimezone(tz);
  const chatId = (env.TELEGRAM_CHAT_ID || env.TELEGRAM_ALLOWED_USER_ID || '').trim();
  const tg = env.TELEGRAM_BOT_TOKEN ? new TelegramClient(env.TELEGRAM_BOT_TOKEN) : null;

  if (!tg || !chatId) {
    return;
  }

  // 1. Daily 22:00 reminder only if nothing was recorded today
  const todayTxs = await listTransactions(env.DB, {
    fromDate: today,
    toDate: today,
    limit: 1,
  });

  if (todayTxs.length === 0) {
    await tg.sendMessage(
      chatId,
      `Nhắc ghi sổ cuối ngày (${formatDisplayDate(today)})\nHôm nay chưa có giao dịch nào được ghi nhận. Nếu có phát sinh thu/chi, bạn có thể nhắn nhanh, gửi ảnh hóa đơn hoặc tin nhắn thoại nhé.`,
    );
  }

  // 2. Sunday weekly digest + early budget alerts (>= 80%)
  const dayOfWeek = new Date(`${today}T00:00:00Z`).getUTCDay();
  if (dayOfWeek === 0) {
    const weekStart = shiftDays(today, -6);
    const prevWeekStart = shiftDays(today, -13);
    const prevWeekEnd = shiftDays(today, -7);
    const currentMonth = today.slice(0, 7);

    const [thisWeek, prevWeek, budgets] = await Promise.all([
      getPeriodSummary(env.DB, { fromDate: weekStart, toDate: today }),
      getPeriodSummary(env.DB, { fromDate: prevWeekStart, toDate: prevWeekEnd }),
      listBudgetsWithUsage(env.DB, currentMonth),
    ]);

    const diff = thisWeek.totalExpense - prevWeek.totalExpense;
    const diffText =
      prevWeek.totalExpense === 0
        ? 'chưa có dữ liệu tuần trước'
        : diff === 0
          ? 'bằng đúng tuần trước'
          : diff > 0
            ? `tăng ${formatVnd(diff)} so với tuần trước`
            : `giảm ${formatVnd(Math.abs(diff))} so với tuần trước`;

    const lines = [summaryText(
      `tuần từ ${formatDisplayDate(weekStart)} đến ${formatDisplayDate(today)}`, thisWeek, ` (${diffText})`,
    )];
    for (const b of budgets.filter(warnBudget)) lines.push('', budgetText(b, true));

    await tg.sendMessage(chatId, lines.join('\n'));
  }
}

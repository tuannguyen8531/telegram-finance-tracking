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
import { buildCsv, escapeHtml, formatVnd } from './utils/format';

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
      lines.push(`<b>Giao dịch định kỳ tự động (${formatDisplayDate(today)}):</b>`);
      for (const { rule, transaction } of created) {
        const sign =
          transaction.type === 'INCOME' ? '+' : transaction.type === 'EXPENSE' ? '-' : '⇄';
        const detail =
          transaction.type === 'TRANSFER'
            ? `${escapeHtml(rule.walletName)} → ${escapeHtml(rule.toWalletName)}`
            : `${escapeHtml(rule.categoryName)} (${escapeHtml(rule.walletName)})`;
        lines.push(
          `• <code>${transaction.id.slice(0, 8)}</code> | <b>${sign}${formatVnd(transaction.amount)}</b> | ${escapeHtml(rule.name)} — ${detail}`,
        );
      }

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
              (b.status === 'REACHED' || b.status === 'EXCEEDED'),
          )
          .map((b) => {
            const label = b.status === 'EXCEEDED' ? 'VƯỢT HẠN MỨC' : 'ĐẠT HẠN MỨC';
            return `• Cảnh báo ngân sách <b>${escapeHtml(b.categoryName)}</b> (${formatDisplayMonth(currentMonth)}): ${label} (${b.percentUsed}% — ${formatVnd(b.spent)}/${formatVnd(b.amount)})`;
          });
        if (warnings.length > 0) {
          lines.push('', ...warnings);
        }
      }
    }

    if (skipped.length > 0) {
      if (lines.length > 0) lines.push('');
      lines.push('<b>Lịch định kỳ chưa thể ghi:</b>');
      for (const { rule, reason } of skipped) {
        lines.push(`• ${escapeHtml(rule.name)}: ${escapeHtml(reason)}`);
      }
    }

    // Keep complete HTML lines together for long lists of due rules.
    let page = '';
    for (const line of lines) {
      if (page && page.length + line.length + 1 > 3900) {
        await tg.sendMessage(chatId, page);
        page = '';
      }
      page = page ? page + '\n' + line : line;
    }
    if (page) await tg.sendMessage(chatId, page);
  }

  // 2. Auto monthly summary + CSV backup on days 1..3 for the previous month (once per month)
  const dayNum = Number(today.slice(8, 10));
  if (tg && chatId && dayNum >= 1 && dayNum <= 3) {
    const prevMonth = getPreviousMonth(today.slice(0, 7));
    const lastBackup = await getSetting(env.DB, 'lastMonthlyBackupMonth');

    if (lastBackup !== prevMonth) {
      const txs = await listTransactions(env.DB, { month: prevMonth, limit: 5000 });

      if (txs.length > 0) {
        const summary = await getPeriodSummary(env.DB, { month: prevMonth });
        const summaryLines = [
          `<b>Tổng kết &amp; Sao lưu tự động tháng ${formatDisplayMonth(prevMonth)}</b>`,
          '',
          `• Tổng thu: <b>${formatVnd(summary.totalIncome)}</b>`,
          `• Tổng chi: <b>${formatVnd(summary.totalExpense)}</b>`,
          `• Chênh lệch: <b>${formatVnd(summary.net)}</b>`,
          `• Số giao dịch: <b>${txs.length}</b>`,
        ];

        const expenses = summary.byCategory.filter((item) => item.type === 'EXPENSE');
        if (expenses.length > 0) {
          summaryLines.push('', '<b>Chi tiêu theo danh mục:</b>');
          for (const item of expenses.slice(0, 8)) {
            summaryLines.push(
              `• ${escapeHtml(item.categoryName)}: <b>${formatVnd(item.total)}</b>`,
            );
          }
        }

        await tg.sendMessage(chatId, summaryLines.join('\n'));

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
        await tg.sendDocument(
          chatId,
          `finance-backup-${prevMonth}.csv`,
          csv,
          `Sao lưu tự động tháng ${formatDisplayMonth(prevMonth)} (${txs.length} giao dịch)`,
        );
      }

      await setSetting(env.DB, 'lastMonthlyBackupMonth', prevMonth);
    }
  }

  // 3. Cleanup expired pending confirmations and old webhook deduplication rows (> 30 days)
  await Promise.all([
    pruneExpiredPendingActions(env.DB),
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
      `<b>Nhắc ghi sổ cuối ngày (${formatDisplayDate(today)}):</b>\nHôm nay chưa có giao dịch nào được ghi nhận. Nếu có phát sinh thu/chi, bạn có thể nhắn nhanh, gửi ảnh hóa đơn hoặc tin nhắn thoại nhé.`,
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

    const lines: string[] = [
      `<b>Tổng kết tuần (${formatDisplayDate(weekStart)} → ${formatDisplayDate(today)})</b>`,
      '',
      `• Thu nhập: <code>+${formatVnd(thisWeek.totalIncome)}</code>`,
      `• Chi tiêu: <code>-${formatVnd(thisWeek.totalExpense)}</code> (${diffText})`,
      `• Chênh lệch: <code>${thisWeek.net >= 0 ? '+' : ''}${formatVnd(thisWeek.net)}</code>`,
      `• Số giao dịch: <b>${thisWeek.count}</b>`,
    ];

    const topExpenses = thisWeek.byCategory
      .filter((c) => c.type === 'EXPENSE')
      .slice(0, 5);
    if (topExpenses.length > 0) {
      lines.push('', '<b>Chi tiêu nhiều nhất tuần này:</b>');
      for (const item of topExpenses) {
        lines.push(`• ${escapeHtml(item.categoryName)}: <code>${formatVnd(item.total)}</code>`);
      }
    }

    const earlyWarnings = budgets.filter((b) => b.percentUsed >= 80);
    if (earlyWarnings.length > 0) {
      lines.push(
        '',
        `<b>Cảnh báo ngân sách tháng ${formatDisplayMonth(currentMonth)} (≥ 80%):</b>`,
      );
      for (const b of earlyWarnings) {
        lines.push(
          `• <b>${escapeHtml(b.categoryName)}</b>: ${b.percentUsed}% (${formatVnd(b.spent)}/${formatVnd(b.amount)})`,
        );
      }
    }

    await tg.sendMessage(chatId, lines.join('\n'));
  }
}

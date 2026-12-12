import { listBudgetsWithUsage } from './db/budgets';
import { pruneExpiredPendingActions, pruneOldProcessedUpdates } from './db/pending';
import { processDueRecurringRules } from './db/recurring';
import { getSetting, getTimezone, setSetting } from './db/settings';
import { getPeriodSummary, listTransactions } from './db/transactions';
import { TelegramClient } from './telegram/client';
import type { AppEnv } from './types';
import { todayInTimezone } from './utils/datetime';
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
      lines.push(`<b>Giao dịch định kỳ tự động (${today}):</b>`);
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
            return `• Cảnh báo ngân sách <b>${escapeHtml(b.categoryName)}</b> (${currentMonth}): ${label} (${b.percentUsed}% — ${formatVnd(b.spent)}/${formatVnd(b.amount)})`;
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

    await tg.sendMessage(chatId, lines.join('\n'));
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
          `<b>Tổng kết &amp; Sao lưu tự động tháng ${prevMonth}</b>`,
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
          `Sao lưu tự động tháng ${prevMonth} (${txs.length} giao dịch)`,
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

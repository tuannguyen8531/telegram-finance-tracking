import { logTask } from '../telemetry';
import { answerFinanceQuestion } from '../ai/analyst';
import { isFollowUp } from '../ai/intent';
import { loadAnalysisContext, saveAnalysisContext, type AnalysisThread } from '../db/analysis-context';
import { getTimezone } from '../db/settings';
import { AppError } from '../errors';
import {
  parseFlexibleMonth,
  todayInTimezone,
} from '../utils/datetime';
import type { TelegramClient } from './client';
import { handleQuickCommand, handleRecurringCommand } from './commands/automation';
import { handleBudgetCommand } from './commands/budgets';
import { handleCategoryCommand } from './commands/categories';
import type { CommandContext } from './commands/context';
import { handleDebtCommand } from './commands/debts';
import {
  handleDeleteCommand,
  handleEditCommand,
  handleExportCommand,
  handleReportCommand,
  handleRestoreCommand,
} from './commands/transactions';
import { handleWalletCommand, sendWalletOverview } from './commands/wallets';
import { helpPage } from './help';
import { groupHelp } from './management';

export async function handleSlashCommand(
  db: D1Database,
  ai: Ai,
  tg: TelegramClient,
  chatId: string,
  text: string,
  thread?: AnalysisThread,
): Promise<void> {
  const trimmed = text.trim();
  const [rawCmd = '', ...rest] = trimmed.split(/\s+/);
  const root = rawCmd.toLowerCase().split('@')[0] ?? '';
  const args = rest.join(' ');
  try {
    if (root === '/balance' || (root === '/wallet' && !args)) {
      await sendWalletOverview({ db, tg, chatId });
      return;
    }
    if (root === '/start' || root === '/help') {
      const page = helpPage(root.slice(1));
      await tg.sendMessage(chatId, page.text, { inlineKeyboard: page.inlineKeyboard });
      return;
    }

    const tz = await getTimezone(db);
    const today = todayInTimezone(tz);
    const currentMonth = today.slice(0, 7);

    const grouped = root === '/wallet' || root === '/category' || root === '/budget';
    const budgetMonth = root === '/budget' && args ? parseFlexibleMonth(args, currentMonth) : null;
    const hasAction = grouped && rest.length > 0 && !budgetMonth;
    const cmd = hasAction ? root + ' ' + rest[0]!.toLowerCase() : root;
    const argsText = hasAction ? rest.slice(1).join(' ') : args;
    const cmdRest = hasAction ? rest.slice(1) : rest;

    const ctx: CommandContext = {
      db,
      ai,
      tg,
      chatId,
      cmd,
      root,
      rest: cmdRest,
      argsText,
      today,
      currentMonth,
      budgetMonth,
    };

    switch (cmd) {
      case '/wallet add':
      case '/wallet edit':
      case '/wallet archive':
      case '/wallet default':
        await handleWalletCommand(ctx);
        return;

      case '/category':
      case '/category add':
      case '/category archive':
        await handleCategoryCommand(ctx);
        return;

      case '/today':
      case '/month':
      case '/year':
      case '/day':
      case '/report':
      case '/recent':
      case '/search':
        await handleReportCommand(ctx);
        return;

      case '/budget set':
      case '/budget':
      case '/budget delete':
        await handleBudgetCommand(ctx);
        return;

      case '/edit':
        await handleEditCommand(ctx);
        return;

      case '/delete':
        await handleDeleteCommand(ctx);
        return;

      case '/restore':
        await handleRestoreCommand(ctx);
        return;

      case '/export':
        await handleExportCommand(ctx);
        return;

      case '/recurring':
        await handleRecurringCommand(ctx);
        return;

      case '/quick':
        await handleQuickCommand(ctx);
        return;

      case '/ask': {
        if (!argsText) {
          await tg.sendMessage(
            chatId,
            [
              'Cú pháp: /ask <câu hỏi về sổ thu chi>',
              'Ví dụ:',
              '/ask tháng này ăn uống có tăng so với tháng trước không?',
              '/ask tuần này khoản nào tốn tiền nhất?',
              '/ask từ đầu năm đến nay uống cà phê hết bao nhiêu?',
            ].join('\n'),
          );
          return;
        }
        if (!thread) {
          logTask('ai_ask');
          await tg.sendMessage(chatId, await answerFinanceQuestion(db, ai, argsText, today));
          return;
        }
        const followUp = isFollowUp(argsText);
        logTask(thread.repliedToId !== undefined ? 'ai_reply' : followUp ? 'ai_follow_up' : 'ai_ask');
        const previous = followUp || thread.repliedToId !== undefined
          ? await loadAnalysisContext(db, chatId, thread).catch(() => undefined)
          : undefined;
        if (followUp && !previous) {
          await tg.sendMessage(chatId, 'Bạn muốn hỏi tiếp về khoản nào? Hãy Reply câu trả lời trong 7 ngày qua hoặc ghi rõ chủ đề và thời gian.');
          return;
        }
        const context = { previous, executed: [] as unknown[] };
        const answer = await answerFinanceQuestion(db, ai, argsText, today, context);
        const ids: number[] = [];
        const last = await tg.sendMessage(chatId, answer, { onPageSent: id => ids.push(id) });
        if (last && context.executed.length) {
          await saveAnalysisContext(db, chatId, thread.userId, ids.length ? ids : [last], context.executed)
            .catch(() => console.warn('analysis_context_save_failed'));
        }
        return;
      }

      case '/debt':
        await handleDebtCommand(ctx);
        return;

      default: {
        if (grouped) {
          await tg.sendMessage(chatId, 'Cú pháp không hợp lệ.\n\n' + groupHelp(root));
          return;
        }
        await tg.sendMessage(
          chatId,
          `Không nhận diện được lệnh ${cmd}. Gõ /help để xem hướng dẫn.`,
        );
      }
    }
  } catch (err) {
    const message =
      err instanceof AppError
        ? err.message
        : 'Chưa thể hiển thị kết quả. Hãy kiểm tra sổ trước khi thử lại.';
    await tg.sendMessage(chatId, message);
  }
}

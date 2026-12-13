import { listBudgetsWithUsage, softDeleteBudget, upsertBudget } from '../../db/budgets';
import { findCategoryByName } from '../../db/categories';
import { AppError } from '../../errors';
import { formatDisplayMonth, parseFlexibleMonth } from '../../utils/datetime';
import {
  formatVnd,
  normalizeCategoryNameKey,
  normalizeVietnamese,
  parseVietnameseAmount,
} from '../../utils/format';
import { actionHelp, managementButtons } from '../management';
import { budgetText } from '../messages';
import type { CommandContext } from './context';

function budgetScope(parts: string[], currentMonth: string) {
  const month = parts.length ? parseFlexibleMonth(parts.at(-1)!, currentMonth) : null;
  const names = month ? parts.slice(0, -1) : parts;
  if (names.length > 1 || (names[0] && parseFlexibleMonth(names[0], currentMonth))) {
    throw new AppError('VALIDATION_ERROR', 'Hãy nhập một danh mục và đặt tháng ở cuối theo dạng MM/YYYY.');
  }
  return { month: month ?? currentMonth, categoryQuery: names[0] ?? '' };
}

export async function handleBudgetCommand(ctx: CommandContext): Promise<void> {
  const { db, tg, chatId, cmd, argsText, currentMonth, budgetMonth } = ctx;

  switch (cmd) {
    case '/budget set': {
      const parts = argsText.split('|').map(p => p.trim());
      const amountToken = parts[0];
      if (!amountToken || parts.some(p => !p)) {
        await tg.sendMessage(chatId, actionHelp(cmd));
        return;
      }
      const amount = parseVietnameseAmount(amountToken);
      if (!amount || amount <= 0) {
        throw new AppError('VALIDATION_ERROR', `Số tiền ngân sách không hợp lệ: "${amountToken}".`);
      }

      const { month, categoryQuery } = budgetScope(parts.slice(1), currentMonth);
      let categoryId: string | null = null;
      let label = 'Tổng chi tiêu tháng';

      if (categoryQuery) {
        const cat = await findCategoryByName(db, categoryQuery, 'EXPENSE', true);
        if (!cat || normalizeVietnamese(cat.name) !== normalizeVietnamese(categoryQuery)) {
          throw new AppError(
            'NOT_FOUND',
            `Không tìm thấy danh mục chi tiêu "${categoryQuery}". Xem danh sách bằng /category.`,
          );
        }
        categoryId = cat.id;
        label = cat.name;
      }

      const budget = await upsertBudget(db, { month, categoryId, amount });
      await tg.sendMessage(
        chatId,
        `Đã lưu ngân sách ${label} (${formatDisplayMonth(budget.month)})\nHạn mức: ${formatVnd(budget.amount)}`,
      );
      return;
    }

    case '/budget': {
      const month = budgetMonth ?? currentMonth;
      const budgets = await listBudgetsWithUsage(db, month);
      if (budgets.length === 0) {
        await tg.sendMessage(
          chatId,
          `Chưa có ngân sách nào cho tháng ${formatDisplayMonth(month)}.\nVí dụ: /budget set 3tr | Ăn uống | ${formatDisplayMonth(month)}`,
          managementButtons('/budget', true, month),
        );
        return;
      }
      await tg.sendMessage(chatId, [
        `Ngân sách tháng ${formatDisplayMonth(month)}`,
        ...budgets.map(b => budgetText(b)),
      ].join('\n\n'), managementButtons('/budget', false, month));
      return;
    }

    case '/budget delete': {
      const parts = argsText.split('|').map(p => p.trim());
      if (parts.some(p => !p)) {
        await tg.sendMessage(chatId, actionHelp(cmd));
        return;
      }
      const { month, categoryQuery } = budgetScope(parts, currentMonth);
      const budgets = await listBudgetsWithUsage(db, month);
      const targetBudget = budgets.find(b => categoryQuery
        ? b.categoryId && normalizeCategoryNameKey(b.categoryName) === normalizeCategoryNameKey(categoryQuery)
        : !b.categoryId);
      if (!targetBudget) {
        throw new AppError('NOT_FOUND', `Không tìm thấy ngân sách cần xóa trong tháng ${formatDisplayMonth(month)}.`);
      }
      await softDeleteBudget(db, targetBudget.id, targetBudget.revision);
      await tg.sendMessage(
        chatId,
        `Đã xóa ngân sách ${targetBudget.categoryName} (${formatDisplayMonth(month)}).`,
      );
      return;
    }
  }
}

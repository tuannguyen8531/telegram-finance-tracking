import {
  archiveCategory,
  createCategory,
  listCategories,
} from '../../db/categories';
import { AppError } from '../../errors';
import type { CategoryType } from '../../types';
import { normalizeCategoryNameKey, transactionTypes as types } from '../../utils/format';
import { actionHelp, managementButtons } from '../management';
import type { CommandContext } from './context';

export async function handleCategoryCommand(ctx: CommandContext): Promise<void> {
  const { db, tg, chatId, cmd, argsText } = ctx;

  switch (cmd) {
    case '/category': {
      const categories = await listCategories(db);
      const income = categories.filter((c) => c.type === 'INCOME');
      const expense = categories.filter((c) => c.type === 'EXPENSE');
      const lines = [
        'Danh mục thu nhập',
        income.map((c) => `• ${c.name}`).join('\n'),
        '',
        'Danh mục chi tiêu',
        expense.map((c) => `• ${c.name}`).join('\n'),
      ];
      await tg.sendMessage(chatId, lines.join('\n'), managementButtons('/category'));
      return;
    }

    case '/category add': {
      const parts = argsText.split('|').map((p) => p.trim());
      const typeToken = parts[0]?.toUpperCase();
      const catName = parts[1];
      if ((typeToken !== 'INCOME' && typeToken !== 'EXPENSE') || !catName || parts.length !== 2) {
        await tg.sendMessage(chatId, actionHelp(cmd));
        return;
      }
      const cat = await createCategory(db, { name: catName, type: typeToken });
      await tg.sendMessage(
        chatId,
        `Đã thêm danh mục ${cat.name} (${types[cat.type]}).`,
      );
      return;
    }

    case '/category archive': {
      const parts = argsText.split('|').map((p) => p.trim());
      const query = parts[0];
      if (!query || parts.length > 2) {
        await tg.sendMessage(chatId, actionHelp(cmd));
        return;
      }
      let filterType: CategoryType | undefined;
      const typePart = parts[1]?.toUpperCase();
      if (typePart === 'INCOME' || typePart === 'EXPENSE') {
        filterType = typePart;
      } else if (typePart) {
        throw new AppError('VALIDATION_ERROR', 'Loại danh mục phải là INCOME hoặc EXPENSE.');
      }
      const matches = (await listCategories(db, { type: filterType }))
        .filter(c => normalizeCategoryNameKey(c.name) === normalizeCategoryNameKey(query));
      if (matches.length > 1) {
        throw new AppError('CONFLICT', 'Tên danh mục trùng nhau. Hãy thêm | INCOME hoặc | EXPENSE.');
      }
      const cat = matches[0];
      if (!cat) {
        throw new AppError('NOT_FOUND', `Không tìm thấy danh mục đang hoạt động "${query}".`);
      }
      const archived = await archiveCategory(db, cat.id);
      await tg.sendMessage(
        chatId,
        `Đã lưu trữ danh mục ${archived.name} (${types[archived.type]}).`,
      );
      return;
    }
  }
}

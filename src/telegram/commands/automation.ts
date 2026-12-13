import { parseTransactionMessages } from '../../ai/parser';
import { findCategoryByName, listCategories } from '../../db/categories';
import {
  createRecurringRule,
  deleteRecurringRule,
  findRecurringRuleByShortId,
  listRecurringRules,
  processDueRecurringRules,
  setRecurringRuleActive,
} from '../../db/recurring';
import {
  createQuickTemplate,
  deleteQuickTemplate,
  findQuickTemplateByShortId,
  listQuickTemplates,
} from '../../db/templates';
import { findWalletByName, listWallets } from '../../db/wallets';
import { AppError } from '../../errors';
import { formatDisplayDate } from '../../utils/datetime';
import { parseVietnameseAmount, transactionTypes as types } from '../../utils/format';
import { chunkButtons } from '../drafts';
import { money, templateText, transactionList } from '../messages';
import type { CommandContext } from './context';

export async function handleRecurringCommand(ctx: CommandContext): Promise<void> {
  const { db, ai, tg, chatId, rest, argsText, today } = ctx;
  const sub = rest[0]?.toLowerCase() ?? '';
  const subArgs = argsText.slice(sub.length).trim();

  if (!sub || sub === 'list') {
    const rules = await listRecurringRules(db);
    if (rules.length === 0) {
      await tg.sendMessage(
        chatId,
        [
          'Chưa có giao dịch định kỳ nào.',
          '',
          'Thêm mới bằng cú pháp:',
          '/recurring add <ngày 1-31> | <EXPENSE|INCOME|TRANSFER> | <số_tiền> | <ví> | <danh_mục/ví_đích> | <tên_lịch>',
          'Ví dụ: /recurring add 5 | EXPENSE | 4tr | VCB | Nhà ở | Tiền thuê nhà',
        ].join('\n'),
      );
      return;
    }

    await tg.sendMessage(chatId, [
      'Giao dịch định kỳ', ...rules.map(templateText),
      '/recurring add ...\n/recurring pause <mã>\n/recurring resume <mã>\n/recurring delete <mã>\n/recurring run',
    ].join('\n\n'));
    return;
  }

  if (sub === 'add') {
    if (!subArgs) {
      await tg.sendMessage(
        chatId,
        [
          'Cách thêm giao dịch định kỳ',
          'Tự nhiên: /recurring add ngày 5 tiền thuê nhà 4tr VCB',
          'Chi tiết: /recurring add <ngày 1-31> | <EXPENSE|INCOME|TRANSFER> | <số_tiền> | <ví> | <danh_mục/ví_đích> | <tên>',
        ].join('\n'),
      );
      return;
    }

    if (!subArgs.includes('|')) {
      const dayMatch = subArgs.match(/^(?:ng[aà]y\s+)?(\d{1,2})\s+(.+)$/i);
      const dayOfMonth = dayMatch ? Number(dayMatch[1]) : NaN;
      const naturalText = dayMatch?.[2]?.trim() ?? '';
      if (
        !Number.isInteger(dayOfMonth) ||
        dayOfMonth < 1 ||
        dayOfMonth > 31 ||
        !naturalText
      ) {
        await tg.sendMessage(
          chatId,
          'Cú pháp tự nhiên: /recurring add ngày <1-31> <mô tả giao dịch>\nVí dụ: /recurring add ngày 5 tiền thuê nhà 4tr VCB',
        );
        return;
      }

      const [wallets, categories] = await Promise.all([
        listWallets(db),
        listCategories(db),
      ]);
      if (wallets.length === 0) {
        throw new AppError('VALIDATION_ERROR', 'Bạn cần tạo ít nhất một ví trước.');
      }
      const drafts = await parseTransactionMessages(ai, naturalText, wallets, categories, today);
      const draft = drafts[0];
      if (!draft) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Chưa nhận diện được số tiền giao dịch. Ví dụ: /recurring add ngày 5 tiền nhà 4tr VCB',
        );
      }

      const created = await createRecurringRule(db, {
        name: draft.note || naturalText,
        type: draft.type,
        amount: draft.amount,
        walletId: draft.walletId,
        toWalletId: draft.toWalletId || undefined,
        categoryId: draft.categoryId || undefined,
        dayOfMonth,
        note: draft.note || naturalText,
      });
      await tg.sendMessage(chatId, 'Đã tạo giao dịch định kỳ\n\n' + templateText(created));
      return;
    }

    const parts = subArgs.split('|').map((s) => s.trim());
    if (parts.length < 6) {
      await tg.sendMessage(
        chatId,
        'Cú pháp: /recurring add <ngày 1-31> | <EXPENSE|INCOME|TRANSFER> | <số_tiền> | <ví> | <danh_mục/ví_đích> | <tên_lịch>\nVí dụ: /recurring add 5 | EXPENSE | 4tr | VCB | Nhà ở | Tiền thuê nhà',
      );
      return;
    }

    const dayOfMonth = Number(parts[0]);
    const type = parts[1]!.toUpperCase();
    const amount = parseVietnameseAmount(parts[2]!);
    if (amount === null || amount <= 0) {
      throw new AppError('VALIDATION_ERROR', `Không hiểu số tiền "${parts[2]}".`);
    }

    const wallet = await findWalletByName(db, parts[3]!);
    if (!wallet) {
      throw new AppError('NOT_FOUND', `Không tìm thấy ví "${parts[3]}".`);
    }

    let toWalletId: string | undefined;
    let categoryId: string | undefined;
    if (type === 'TRANSFER') {
      const toWallet = await findWalletByName(db, parts[4]!);
      if (!toWallet) {
        throw new AppError('NOT_FOUND', `Không tìm thấy ví đích "${parts[4]}".`);
      }
      toWalletId = toWallet.id;
    } else if (type === 'INCOME' || type === 'EXPENSE') {
      const cat = await findCategoryByName(db, parts[4]!, type);
      if (!cat) {
        throw new AppError(
          'NOT_FOUND',
          `Không tìm thấy danh mục ${types[type]} "${parts[4]}".`,
        );
      }
      categoryId = cat.id;
    } else {
      throw new AppError('VALIDATION_ERROR', 'Loại phải là EXPENSE, INCOME hoặc TRANSFER.');
    }

    const name = parts.slice(5).join(' | ').trim();
    const created = await createRecurringRule(db, {
      name,
      type,
      amount,
      walletId: wallet.id,
      toWalletId,
      categoryId,
      dayOfMonth,
      note: name,
    });

    await tg.sendMessage(chatId, 'Đã tạo giao dịch định kỳ\n\n' + templateText(created));
    return;
  }

  if (sub === 'pause' || sub === 'resume' || sub === 'delete') {
    if (!subArgs) {
      await tg.sendMessage(
        chatId,
        `Cú pháp: /recurring ${sub} <mã>`,
      );
      return;
    }
    const rule = await findRecurringRuleByShortId(db, subArgs);
    if (!rule) {
      throw new AppError('NOT_FOUND', `Không tìm thấy giao dịch định kỳ "${subArgs}".`);
    }
    if (sub === 'delete') {
      await deleteRecurringRule(db, rule.id);
      await tg.sendMessage(chatId, `Đã xóa giao dịch định kỳ ${rule.name}.`);
    } else {
      const nextActive = sub === 'resume';
      await setRecurringRuleActive(db, rule.id, nextActive);
      await tg.sendMessage(
        chatId,
        `Đã ${nextActive ? 'bật lại' : 'tạm dừng'} giao dịch định kỳ ${rule.name}.`,
      );
    }
    return;
  }

  if (sub === 'run') {
    const { created, skipped } = await processDueRecurringRules(db, today);
    if (created.length === 0 && skipped.length === 0) {
      await tg.sendMessage(
        chatId,
        `Không có giao dịch định kỳ nào đến hạn tính tới ${formatDisplayDate(today)}.`,
      );
      return;
    }
    const lines: string[] = [];
    if (created.length > 0) {
      lines.push(`Đã lưu ${created.length} giao dịch định kỳ`, '',
        transactionList(created.map(({ rule, transaction }) => ({ ...rule, ...transaction }))));
    }
    if (skipped.length > 0) {
      if (lines.length > 0) lines.push('');
      lines.push('Giao dịch định kỳ chưa thể ghi');
      for (const item of skipped) {
        lines.push(`${item.rule.name}: ${item.reason}`);
      }
    }
    await tg.sendMessage(chatId, lines.join('\n'));
    return;
  }

  await tg.sendMessage(
    chatId,
    'Lệnh con không hợp lệ. Dùng: /recurring, /recurring add ..., /recurring pause|resume|delete <mã>, hoặc /recurring run.',
  );
}

export async function handleQuickCommand(ctx: CommandContext): Promise<void> {
  const { db, ai, tg, chatId, rest, argsText, today } = ctx;
  const sub = rest[0]?.toLowerCase() ?? '';
  const subArgs = argsText.slice(sub.length).trim();

  if (!sub || sub === 'list') {
    const templates = await listQuickTemplates(db);
    if (templates.length === 0) {
      await tg.sendMessage(
        chatId,
        [
          'Chưa có mẫu nhanh nào.',
          '',
          'Thêm mới bằng cú pháp:',
          '/quick add <EXPENSE|INCOME|TRANSFER> | <số_tiền> | <ví> | <danh_mục/ví_đích> | <tên_mẫu>',
          'Ví dụ: /quick add EXPENSE | 35k | Tiền mặt | Ăn uống | Cà phê sáng',
        ].join('\n'),
      );
      return;
    }

    const lines = ['Mẫu nhanh', '', templates.map(templateText).join('\n\n'), '',
      'Chọn mẫu để xem trước.\n/quick add ...\n/quick delete <mã>'];
    const buttons = templates.map((t) => ({
      text: `${t.name}: ${money(t.type, t.amount)}`,
      callback_data: `qt:${t.id}`,
    }));

    await tg.sendMessage(chatId, lines.join('\n'), { inlineKeyboard: chunkButtons(buttons, 2) });
    return;
  }

  if (sub === 'add') {
    if (!subArgs) {
      await tg.sendMessage(
        chatId,
        [
          'Cách thêm mẫu nhanh',
          'Tự nhiên: /quick add cà phê sáng 35k tiền mặt',
          'Chi tiết: /quick add <EXPENSE|INCOME|TRANSFER> | <số_tiền> | <ví> | <danh_mục/ví_đích> | <tên>',
        ].join('\n'),
      );
      return;
    }

    if (!subArgs.includes('|')) {
      const [wallets, categories] = await Promise.all([
        listWallets(db),
        listCategories(db),
      ]);
      if (wallets.length === 0) {
        throw new AppError('VALIDATION_ERROR', 'Bạn cần tạo ít nhất một ví trước.');
      }
      const drafts = await parseTransactionMessages(ai, subArgs, wallets, categories, today);
      const draft = drafts[0];
      if (!draft) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Chưa nhận diện được số tiền. Ví dụ: /quick add cà phê sáng 35k tiền mặt',
        );
      }

      const created = await createQuickTemplate(db, {
        name: draft.note || subArgs,
        type: draft.type,
        amount: draft.amount,
        walletId: draft.walletId,
        toWalletId: draft.toWalletId || undefined,
        categoryId: draft.categoryId || undefined,
        note: draft.note || subArgs,
      });
      await tg.sendMessage(chatId, 'Đã lưu mẫu nhanh\n\n' + templateText(created) + '\n\nDùng /quick để chọn mẫu.');
      return;
    }

    const parts = subArgs.split('|').map((s) => s.trim());
    if (parts.length < 5) {
      await tg.sendMessage(
        chatId,
        'Cú pháp: /quick add <EXPENSE|INCOME|TRANSFER> | <số_tiền> | <ví> | <danh_mục/ví_đích> | <tên_mẫu>\nVí dụ: /quick add EXPENSE | 35k | Tiền mặt | Ăn uống | Cà phê sáng',
      );
      return;
    }

    const type = parts[0]!.toUpperCase();
    const amount = parseVietnameseAmount(parts[1]!);
    if (amount === null || amount <= 0) {
      throw new AppError('VALIDATION_ERROR', `Không hiểu số tiền "${parts[1]}".`);
    }

    const wallet = await findWalletByName(db, parts[2]!);
    if (!wallet) {
      throw new AppError('NOT_FOUND', `Không tìm thấy ví "${parts[2]}".`);
    }

    let toWalletId: string | undefined;
    let categoryId: string | undefined;
    if (type === 'TRANSFER') {
      const toWallet = await findWalletByName(db, parts[3]!);
      if (!toWallet) {
        throw new AppError('NOT_FOUND', `Không tìm thấy ví đích "${parts[3]}".`);
      }
      toWalletId = toWallet.id;
    } else if (type === 'INCOME' || type === 'EXPENSE') {
      const cat = await findCategoryByName(db, parts[3]!, type);
      if (!cat) {
        throw new AppError(
          'NOT_FOUND',
          `Không tìm thấy danh mục ${types[type]} "${parts[3]}".`,
        );
      }
      categoryId = cat.id;
    } else {
      throw new AppError('VALIDATION_ERROR', 'Loại phải là EXPENSE, INCOME hoặc TRANSFER.');
    }

    const name = parts.slice(4).join(' | ').trim();
    const created = await createQuickTemplate(db, {
      name,
      type,
      amount,
      walletId: wallet.id,
      toWalletId,
      categoryId,
      note: name,
    });

    await tg.sendMessage(chatId, 'Đã lưu mẫu nhanh\n\n' + templateText(created) + '\n\nDùng /quick để chọn mẫu.');
    return;
  }

  if (sub === 'delete') {
    if (!subArgs) {
      await tg.sendMessage(chatId, 'Cú pháp: /quick delete <mã>');
      return;
    }
    const tpl = await findQuickTemplateByShortId(db, subArgs);
    if (!tpl) {
      throw new AppError('NOT_FOUND', `Không tìm thấy mẫu nhanh "${subArgs}".`);
    }
    await deleteQuickTemplate(db, tpl.id);
    await tg.sendMessage(chatId, `Đã xóa mẫu nhanh ${tpl.name}.`);
    return;
  }

  await tg.sendMessage(
    chatId,
    'Lệnh con không hợp lệ. Dùng: /quick, /quick add ..., hoặc /quick delete <mã>.',
  );
}

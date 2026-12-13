import { actionHelp, groupHelp, managementButtons } from './management';
import { sendBrowser } from './pagination';
import { helpPage } from './help';
import { transactionCode, walletTypes, money, transactionList, templateText, debtText, settlement,
  budgetText } from './messages';
import { answerFinanceQuestion } from '../ai/analyst';
import { parseTransactionMessages } from '../ai/parser';
import { listBudgetsWithUsage, softDeleteBudget, upsertBudget } from '../db/budgets';
import {
  archiveCategory,
  createCategory,
  findCategoryByName,
  listCategories,
} from '../db/categories';
import {
  createDebt,
  deleteDebt,
  findDebtByShortId,
  listDebts,
  settleDebt,
} from '../db/debts';
import {
  createRecurringRule,
  deleteRecurringRule,
  findRecurringRuleByShortId,
  listRecurringRules,
  processDueRecurringRules,
  setRecurringRuleActive,
} from '../db/recurring';
import {
  createQuickTemplate,
  deleteQuickTemplate,
  findQuickTemplateByShortId,
  listQuickTemplates,
} from '../db/templates';
import { getDefaultWalletId, getTimezone, setDefaultWalletId } from '../db/settings';
import {
  findTransactionByShortId,
  listTransactions,
  restoreTransaction,
  softDeleteTransaction,
  updateTransaction,
} from '../db/transactions';
import {
  archiveWallet,
  calculateTotalAssets,
  createWallet,
  findWalletByName,
  listWallets,
  listWalletsWithBalances,
  updateWallet,
} from '../db/wallets';
import { AppError } from '../errors';
import type { CategoryType } from '../types';
import {
  currentMonthInTimezone,
  formatDisplayDate,
  formatDisplayMonth,
  parseFlexibleDate,
  parseFlexibleMonth,
  todayInTimezone,
} from '../utils/datetime';
import {
  buildCsv,
  transactionTypes as types,
  formatVnd,
  parseVietnameseAmount,
  normalizeVietnamese,
  normalizeCategoryNameKey,
} from '../utils/format';
import type { TelegramClient } from './client';

function budgetScope(parts: string[], currentMonth: string) {
  const month = parts.length ? parseFlexibleMonth(parts.at(-1)!, currentMonth) : null;
  const names = month ? parts.slice(0, -1) : parts;
  if (names.length > 1 || (names[0] && parseFlexibleMonth(names[0], currentMonth))) {
    throw new AppError('VALIDATION_ERROR', 'Hãy nhập một danh mục và đặt tháng ở cuối theo dạng MM/YYYY.');
  }
  return { month: month ?? currentMonth, categoryQuery: names[0] ?? '' };
}

function parseEditArgs(
  rawArgs: string,
  today: string,
): { amount?: number; date?: string; note?: string } {
  const result: { amount?: number; date?: string; note?: string } = {};
  const regex = /\b(amount|date|note)=("([^"]*)"|'([^']*)'|(\S+))/gi;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(rawArgs)) !== null) {
    const key = (match[1] ?? '').toLowerCase();
    const value = match[3] ?? match[4] ?? match[5] ?? '';

    if (key === 'amount') {
      const parsed = parseVietnameseAmount(value);
      if (!parsed || parsed <= 0) {
        throw new AppError('VALIDATION_ERROR', `Số tiền không hợp lệ: "${value}".`);
      }
      result.amount = parsed;
    } else if (key === 'date') {
      const parsedDate = parseFlexibleDate(value, today);
      if (!parsedDate) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Ngày không hợp lệ: "${value}" (dùng DD/MM/YYYY hoặc YYYY-MM-DD).`,
        );
      }
      result.date = parsedDate;
    } else if (key === 'note') {
      // If note= was unquoted and followed by plain words without key=, capture rest of line
      if (match[3] === undefined && match[4] === undefined) {
        const after = rawArgs.slice(match.index + 'note='.length);
        const nextKeyIdx = after.search(/\s+\b(amount|date)=/i);
        result.note = (nextKeyIdx === -1 ? after : after.slice(0, nextKeyIdx)).trim();
      } else {
        result.note = value;
      }
    }
  }

  return result;
}

export async function handleSlashCommand(
  db: D1Database,
  ai: Ai,
  tg: TelegramClient,
  chatId: string,
  text: string,
): Promise<void> {
  const trimmed = text.trim();
  const [rawCmd = '', ...rest] = trimmed.split(/\s+/);
  const root = rawCmd.toLowerCase().split('@')[0] ?? '';
  const args = rest.join(' ');
  const tz = await getTimezone(db);
  const today = todayInTimezone(tz);
  const currentMonth = currentMonthInTimezone(tz);

  const grouped = root === '/wallet' || root === '/category' || root === '/budget';
  const budgetMonth = root === '/budget' && args ? parseFlexibleMonth(args, currentMonth) : null;
  const hasAction = grouped && rest.length > 0 && !budgetMonth;
  const cmd = hasAction ? root + ' ' + rest[0]!.toLowerCase() : root;
  const argsText = hasAction ? rest.slice(1).join(' ') : args;

  try {
    switch (cmd) {
      case '/start':
      case '/help': {
        const page = helpPage(cmd.slice(1));
        await tg.sendMessage(chatId, page.text, { inlineKeyboard: page.inlineKeyboard });
        return;
      }

      case '/wallet add': {
        const parts = argsText.split('|').map((p) => p.trim());
        const name = parts[0];
        const type = parts[1]?.toUpperCase();
        const balanceToken = parts[2];
        if (!name || parts.length > 3 || !type || !['CASH', 'BANK', 'EWALLET', 'OTHER'].includes(type)) {
          await tg.sendMessage(chatId, actionHelp(cmd));
          return;
        }
        let openingBalance = 0;
        if (balanceToken) {
          const parsed = parseVietnameseAmount(balanceToken);
          if (parsed === null) {
            throw new AppError('VALIDATION_ERROR', `Không hiểu số dư "${balanceToken}".`);
          }
          openingBalance = parsed;
        }

        const wallet = await createWallet(db, {
          name,
          type,
          openingBalance,
          openedOn: today,
        });
        await tg.sendMessage(
          chatId,
          `Đã tạo ví ${wallet.name} (${walletTypes[wallet.type]})\nSố dư ban đầu: ${formatVnd(wallet.openingBalance)}`,
        );
        return;
      }

      case '/wallet edit': {
        const parts = argsText.split('|').map((p) => p.trim());
        const targetName = parts[0];
        if (!targetName || parts.length < 2 || parts.length > 4) {
          await tg.sendMessage(chatId, actionHelp(cmd));
          return;
        }
        const wallet = await findWalletByName(db, targetName, true);
        if (!wallet || normalizeVietnamese(wallet.name) !== normalizeVietnamese(targetName)) {
          throw new AppError('NOT_FOUND', `Không tìm thấy ví "${targetName}".`);
        }

        const newName = parts[1] && parts[1] !== '-' ? parts[1] : undefined;
        const newType = parts[2] && parts[2] !== '-' ? parts[2] : undefined;
        let newOpening: number | undefined;
        if (parts[3] && parts[3] !== '-') {
          const parsed = parseVietnameseAmount(parts[3]);
          if (parsed === null) {
            throw new AppError('VALIDATION_ERROR', `Số dư ban đầu không hợp lệ: "${parts[3]}".`);
          }
          newOpening = parsed;
        }

        const updated = await updateWallet(db, wallet.id, {
          name: newName,
          type: newType,
          openingBalance: newOpening,
        });
        await tg.sendMessage(
          chatId,
          `Đã cập nhật ví ${updated.name} (${walletTypes[updated.type]})\nSố dư ban đầu: ${formatVnd(updated.openingBalance)}`,
        );
        return;
      }

      case '/wallet archive': {
        if (!argsText) {
          await tg.sendMessage(chatId, actionHelp(cmd));
          return;
        }
        const wallet = await findWalletByName(db, argsText, false);
        if (!wallet || normalizeVietnamese(wallet.name) !== normalizeVietnamese(argsText)) {
          throw new AppError('NOT_FOUND', `Không tìm thấy ví đang hoạt động "${argsText}".`);
        }
        const archived = await archiveWallet(db, wallet.id);
        await tg.sendMessage(
          chatId,
          `Đã lưu trữ ví ${archived.name}.`,
        );
        return;
      }

      case '/wallet default': {
        if (!argsText) {
          await tg.sendMessage(chatId, actionHelp(cmd));
          return;
        }
        const wallet = await findWalletByName(db, argsText, false);
        if (!wallet || normalizeVietnamese(wallet.name) !== normalizeVietnamese(argsText)) {
          throw new AppError('NOT_FOUND', `Không tìm thấy ví đang hoạt động "${argsText}".`);
        }
        await setDefaultWalletId(db, wallet.id);
        await tg.sendMessage(
          chatId,
          `Đã đặt ví mặc định: ${wallet.name} (${walletTypes[wallet.type]}).`,
        );
        return;
      }

      case '/wallet':
      case '/balance': {
        const [activeWallets, totalAssets, defaultWalletId] = await Promise.all([
          listWalletsWithBalances(db, false),
          calculateTotalAssets(db),
          getDefaultWalletId(db),
        ]);
        if (activeWallets.length === 0) {
          await tg.sendMessage(
            chatId,
            'Chưa có ví nào. Hãy tạo ví đầu tiên bằng lệnh:\n/wallet add Tiền mặt | CASH | 0',
            managementButtons('/wallet', true),
          );
          return;
        }
        const activeTotal = activeWallets.reduce((sum, w) => sum + w.balance, 0);
        const archivedDiff = totalAssets - activeTotal;
        const effectiveDefaultId =
          activeWallets.find((w) => w.id === defaultWalletId)?.id ?? activeWallets[0]?.id;
        const lines = [
          'Số dư các ví hiện tại',
          '',
          ...activeWallets.map((w) => {
            const defMark = activeWallets.length > 1 && w.id === effectiveDefaultId ? '*' : '';
            const negTag = w.balance < 0 ? ' (số dư âm)' : '';
            return `• ${w.name}${defMark} (${walletTypes[w.type]}): ${formatVnd(w.balance)}${negTag}`;
          }),
          '',
          `Tổng tài sản: ${formatVnd(totalAssets)}` +
            (archivedDiff !== 0 ? ' (đã gồm ví lưu trữ còn số dư)' : ''),
        ];
        await tg.sendMessage(chatId, lines.join('\n'), managementButtons('/wallet'));
        return;
      }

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

      case '/today':
        await sendBrowser(db, tg, chatId, 'd' + today);
        return;

      case '/month': {
        const month = argsText ? parseFlexibleMonth(argsText, currentMonth) : currentMonth;
        if (!month) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: /month [MM/YYYY | YYYY-MM | tháng trước]\nVí dụ: /month 11/2026 hoặc /month tháng trước',
          );
          return;
        }
        await sendBrowser(db, tg, chatId, 'm' + month);
        return;
      }

      case '/year': {
        const year = rest[0] && /^\d{4}$/.test(rest[0]) ? rest[0] : today.slice(0, 4);
        await sendBrowser(db, tg, chatId, 'y' + year);
        return;
      }

      case '/day': {
        const targetDate = argsText ? parseFlexibleDate(argsText, today) : today;
        if (!targetDate) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: /day [DD/MM/YYYY | DD/MM | YYYY-MM-DD | hôm qua]\nVí dụ: /day 10/12/2026 hoặc /day 10/12',
          );
          return;
        }
        await sendBrowser(db, tg, chatId, 'd' + targetDate);
        return;
      }

      case '/report': {
        const parts = argsText.split('|').map((p) => p.trim()).filter(Boolean);
        const fromDate = parts[0] ? parseFlexibleDate(parts[0], today) : null;
        const toDate = parts[1] ? parseFlexibleDate(parts[1], today) : fromDate;
        if (!fromDate || !toDate) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: /report <DD/MM/YYYY> [| <DD/MM/YYYY>]\nVí dụ: /report 10/12/2026 hoặc /report 01/12/2026 | 12/12/2026',
          );
          return;
        }
        await sendBrowser(db, tg, chatId, `b${fromDate}_${toDate}`);
        return;
      }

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

      case '/recent': {
        const n = Number(rest[0]);
        const limit = Number.isInteger(n) && n > 0 && n <= 30 ? n : '';
        await sendBrowser(db, tg, chatId, 'r' + limit);
        return;
      }

      case '/search': {
        if (!argsText) {
          await tg.sendMessage(chatId, 'Cú pháp: /search <từ khóa ghi chú>');
          return;
        }
        await sendBrowser(db, tg, chatId, 's', argsText);
        return;
      }

      case '/edit': {
        const prefix = rest[0]?.trim();
        const editBody = rest.slice(1).join(' ').trim();
        if (!prefix || !editBody) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: /edit <mã> amount=... date=DD/MM/YYYY note=...\nVí dụ: /edit a1b2c3d4 amount=55k note=ăn trưa',
          );
          return;
        }
        const tx = await findTransactionByShortId(db, prefix, false);
        if (!tx) {
          throw new AppError('NOT_FOUND', `Không tìm thấy giao dịch với mã "${prefix}".`);
        }
        const patch = parseEditArgs(editBody, today);
        if (
          patch.amount === undefined &&
          patch.date === undefined &&
          patch.note === undefined
        ) {
          throw new AppError(
            'VALIDATION_ERROR',
            'Cần cung cấp ít nhất một trường: amount=..., date=..., hoặc note=...',
          );
        }
        const updated = await updateTransaction(
          db,
          tx.id,
          { ...patch, expectedRevision: tx.revision },
          today,
        );
        await tg.sendMessage(
          chatId,
          'Đã cập nhật giao dịch\n\n' + transactionList([updated]),
        );
        return;
      }

      case '/delete': {
        const prefix = rest[0]?.trim();
        if (!prefix) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: /delete <mã> (lấy từ lệnh /recent)',
          );
          return;
        }
        const tx = await findTransactionByShortId(db, prefix, false);
        if (!tx) {
          throw new AppError('NOT_FOUND', `Không tìm thấy giao dịch với mã "${prefix}".`);
        }
        await softDeleteTransaction(db, tx.id, tx.revision);
        await tg.sendMessage(
          chatId,
          `Đã xóa giao dịch\n\n${transactionList([tx])}\n\nKhôi phục bằng /restore ${transactionCode(tx.id)}`,
        );
        return;
      }

      case '/restore': {
        const prefix = rest[0]?.trim();
        if (!prefix) {
          await tg.sendMessage(chatId, 'Cú pháp: /restore <mã>');
          return;
        }
        const tx = await findTransactionByShortId(db, prefix, true);
        if (!tx) {
          throw new AppError('NOT_FOUND', `Không tìm thấy giao dịch với mã "${prefix}".`);
        }
        const restored = await restoreTransaction(db, tx.id);
        await tg.sendMessage(
          chatId,
          'Đã khôi phục giao dịch\n\n' + transactionList([restored]),
        );
        return;
      }

      case '/export': {
        const month = argsText ? parseFlexibleMonth(argsText, currentMonth) : undefined;
        if (argsText && !month) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: /export [MM/YYYY | YYYY-MM | tháng trước]',
          );
          return;
        }
        const txs = await listTransactions(db, { month: month ?? undefined });
        if (txs.length === 0) {
          await tg.sendMessage(
            chatId,
            month
              ? `Không có giao dịch nào trong tháng ${formatDisplayMonth(month)} để xuất.`
              : 'Chưa có giao dịch nào để xuất.',
          );
          return;
        }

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
        const filename = month ? `finance-${month}.csv` : `finance-all-${today}.csv`;
        await tg.sendDocument(
          chatId,
          filename,
          csv,
          `Xuất ${txs.length} giao dịch${month ? ` tháng ${formatDisplayMonth(month)}` : ''} (mở bằng Excel).`,
        );
        return;
      }

      case '/recurring': {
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
        return;
      }

      case '/quick': {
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
          const rows: Array<Array<{ text: string; callback_data: string }>> = [];
          for (let i = 0; i < buttons.length; i += 2) {
            rows.push(buttons.slice(i, i + 2));
          }

          await tg.sendMessage(chatId, lines.join('\n'), { inlineKeyboard: rows });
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
        return;
      }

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
        const answer = await answerFinanceQuestion(db, ai, argsText, today);
        await tg.sendMessage(chatId, answer);
        return;
      }

      case '/debt': {
        const sub = rest[0]?.toLowerCase() ?? '';
        const subArgs = argsText.slice(sub.length).trim();

        if (!sub || sub === 'list' || sub === 'all') {
          const includeSettled = sub === 'all';
          const debts = await listDebts(db, includeSettled);
          if (debts.length === 0) {
            await tg.sendMessage(
              chatId,
              [
                includeSettled
                  ? 'Chưa có khoản vay hoặc cho vay nào.'
                  : 'Hiện không có khoản vay hoặc cho vay nào đang mở.',
                '',
                'Thêm mới bằng cú pháp:',
                '/debt add <LENT|BORROWED> | <tên_người> | <số_tiền> | <ví> [| <ghi_chú>] [| <hạn_trả>]',
                'Ví dụ: /debt add LENT | Minh | 500k | VCB | Ứng tiền ăn',
              ].join('\n'),
            );
            return;
          }

          const lentOpen = debts.filter((d) => d.status === 'OPEN' && d.direction === 'LENT');
          const borrowedOpen = debts.filter(
            (d) => d.status === 'OPEN' && d.direction === 'BORROWED',
          );
          const totalLent = lentOpen.reduce((s, d) => s + d.amount, 0);
          const totalBorrowed = borrowedOpen.reduce((s, d) => s + d.amount, 0);

          const lines: string[] = [
            includeSettled
              ? 'Vay và cho vay'
              : 'Vay và cho vay chưa tất toán',
            '',
            debts.map(debtText).join('\n\n'),
          ];

          if (totalLent > 0 || totalBorrowed > 0) {
            lines.push('');
            if (totalLent > 0) lines.push(`Tổng đang cho vay: ${formatVnd(totalLent)}`);
            if (totalBorrowed > 0) lines.push(`Tổng đang đi vay: ${formatVnd(totalBorrowed)}`);
          }

          lines.push(
            '',
            'Lệnh: /debt add ..., /debt settle <mã>, /debt delete <mã>, /debt all',
          );

          const openDebts = debts.filter((d) => d.status === 'OPEN').slice(0, 10);
          const buttons = openDebts.map((d) => ({
            text: `${d.direction === 'LENT' ? 'Thu hồi' : 'Trả nợ'}: ${d.person} (${formatVnd(d.amount)})`,
            callback_data: `ds:${d.id}`,
          }));
          const rows: Array<Array<{ text: string; callback_data: string }>> = [];
          for (let i = 0; i < buttons.length; i += 2) {
            rows.push(buttons.slice(i, i + 2));
          }

          await tg.sendMessage(
            chatId,
            lines.join('\n'),
            rows.length > 0 ? { inlineKeyboard: rows } : undefined,
          );
          return;
        }

        if (sub === 'add') {
          const parts = subArgs.split('|').map((p) => p.trim());
          if (parts.length < 4) {
            await tg.sendMessage(
              chatId,
              'Cú pháp: /debt add <LENT|BORROWED> | <tên_người> | <số_tiền> | <ví> [| <ghi_chú>] [| <hạn_trả>]\nVí dụ: /debt add LENT | Minh | 500k | VCB | Ứng tiền ăn',
            );
            return;
          }

          const amount = parseVietnameseAmount(parts[2]!);
          if (amount === null || amount <= 0) {
            throw new AppError('VALIDATION_ERROR', `Không hiểu số tiền "${parts[2]}".`);
          }

          const wallet = await findWalletByName(db, parts[3]!);
          if (!wallet) {
            throw new AppError('NOT_FOUND', `Không tìm thấy ví "${parts[3]}".`);
          }

          let note = '';
          let dueDate: string | undefined;
          for (const extra of parts.slice(4)) {
            if (!extra) continue;
            const parsedDate = parseFlexibleDate(extra, today);
            if (parsedDate && !dueDate) {
              dueDate = parsedDate;
            } else {
              note = note ? `${note} | ${extra}` : extra;
            }
          }

          const created = await createDebt(db, {
            direction: parts[0]!,
            person: parts[1]!,
            amount,
            walletId: wallet.id,
            note,
            dueDate,
          });

          await tg.sendMessage(chatId, 'Đã lưu vào sổ vay và cho vay\n\n' + debtText(created));
          return;
        }

        if (sub === 'settle') {
          if (!subArgs) {
            await tg.sendMessage(chatId, 'Cú pháp: /debt settle <mã>');
            return;
          }
          const debt = await findDebtByShortId(db, subArgs);
          if (!debt) {
            throw new AppError('NOT_FOUND', `Không tìm thấy khoản vay "${subArgs}".`);
          }
          const { transaction } = await settleDebt(db, debt.id, today);
          const sent = await tg.sendMessage(chatId, settlement(debt, transaction)).catch(() => null);
          if (sent === null) {
            await tg.sendMessage(chatId, 'Đã tất toán. Xem giao dịch bằng /recent.');
          }
          return;
        }

        if (sub === 'delete') {
          if (!subArgs) {
            await tg.sendMessage(chatId, 'Cú pháp: /debt delete <mã>');
            return;
          }
          const debt = await findDebtByShortId(db, subArgs);
          if (!debt) {
            throw new AppError('NOT_FOUND', `Không tìm thấy khoản vay "${subArgs}".`);
          }
          await deleteDebt(db, debt.id);
          await tg.sendMessage(
            chatId,
            `Đã xóa khoản vay với ${debt.person} (${formatVnd(debt.amount)}).`,
          );
          return;
        }

        await tg.sendMessage(
          chatId,
          'Lệnh con không hợp lệ. Dùng: /debt, /debt all, /debt add ..., /debt settle <mã>, hoặc /debt delete <mã>.',
        );
        return;
      }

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

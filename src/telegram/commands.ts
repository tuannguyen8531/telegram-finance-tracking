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
import { getTimezone } from '../db/settings';
import {
  findTransactionByShortId,
  getPeriodSummary,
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
  escapeHtml,
  formatVnd,
  parseVietnameseAmount,
} from '../utils/format';
import type { TelegramClient } from './client';

function formatHelp(): string {
  return [
    '<b>Sổ Thu Chi Cá Nhân — Hướng dẫn nhanh</b>',
    '',
    '<b>1. Ghi 1 hoặc nhiều giao dịch tự nhiên (Workers AI):</b>',
    '• <code>ăn phở sáng 45k</code>',
    '• <code>nhận lương 20tr vào VCB</code>',
    '• <code>chuyển 2tr từ VCB sang Tiền mặt</code>',
    '• <code>sáng ăn phở 45k, trưa cơm 50k, chiều đổ xăng 60k</code>',
    '• Hoặc gửi trực tiếp <b>ảnh hóa đơn / biên lai</b> hoặc <b>tin nhắn thoại (Voice)</b>',
    '• Khi xem trước có thể bấm <b>Đổi ví / Đổi danh mục</b> hoặc <b>Reply</b> để sửa nhanh',
    '',
    '<b>2. Quản lý ví:</b>',
    '• <code>/wallet &lt;tên&gt; | &lt;CASH|BANK|EWALLET|OTHER&gt; [| &lt;số_dư&gt;]</code>',
    '• <code>/wallets</code> hoặc <code>/balance</code> — Số dư ví &amp; tổng tài sản',
    '• <code>/wallet_edit &lt;tên_cũ&gt; | &lt;tên_mới|-&gt; | &lt;loại|-&gt; | &lt;số_dư|-&gt;</code>',
    '• <code>/wallet_archive &lt;tên_ví&gt;</code> — Lưu trữ ví (số dư phải = 0)',
    '',
    '<b>3. Quản lý danh mục:</b>',
    '• <code>/categories</code> — Xem danh mục thu/chi',
    '• <code>/cat_add &lt;INCOME|EXPENSE&gt; | &lt;tên&gt;</code>',
    '• <code>/cat_archive &lt;tên&gt; [| &lt;INCOME|EXPENSE&gt;]</code>',
    '',
    '<b>4. Thống kê &amp; Ngân sách:</b>',
    '• <code>/today</code> | <code>/day [DD/MM/YYYY|DD/MM|hôm qua]</code> — Chi tiết 1 ngày',
    '• <code>/month [MM/YYYY|YYYY-MM|tháng trước]</code> | <code>/year [YYYY]</code>',
    '• <code>/report &lt;ngày&gt; [| &lt;ngày&gt;]</code> — Tổng kết theo ngày/khoảng ngày',
    '• <code>/budget &lt;số_tiền&gt; [| &lt;danh_mục&gt;] [| &lt;tháng&gt;]</code>',
    '• <code>/budgets [tháng]</code> | <code>/budget_delete [&lt;danh_mục&gt;] [| &lt;tháng&gt;]</code>',
    '',
    '<b>5. Tra cứu, sửa, xóa &amp; xuất/nhập CSV:</b>',
    '• <code>/recent [số_lượng]</code> | <code>/search &lt;từ_khóa&gt;</code>',
    '• <code>/edit &lt;mã_ngắn&gt; amount=... date=YYYY-MM-DD note=...</code>',
    '• <code>/delete &lt;mã_ngắn&gt;</code> | <code>/restore &lt;mã_ngắn&gt;</code>',
    '• <code>/export [YYYY-MM]</code> — Xuất tệp CSV (mở đẹp bằng Excel)',
    '• Gửi tệp <code>.csv</code> vào chat để nhập lại giao dịch hàng loạt',
    '',
    '<b>6. Giao dịch định kỳ (/recurring):</b>',
    '• <code>/recurring</code> — Xem danh sách lịch định kỳ',
    '• Tự nhiên: <code>/recurring add ngày 5 tiền thuê nhà 4tr VCB</code>',
    '• Chi tiết: <code>/recurring add &lt;ngày&gt; | &lt;loại&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên&gt;</code>',
    '• <code>/recurring pause|resume|delete &lt;mã&gt;</code> | <code>/recurring run</code>',
    '',
    '<b>7. Mẫu nhanh (/quick), Vay/Nợ (/debt) &amp; Hỏi AI (/ask):</b>',
    '• <code>/quick</code> — Mở nút bấm ghi nhanh 1 chạm',
    '• Tự nhiên: <code>/quick add cà phê sáng 35k tiền mặt</code>',
    '• Chi tiết: <code>/quick add &lt;loại&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên&gt;</code>',
    '• <code>/quick delete &lt;mã&gt;</code>',
    '• <code>/debt</code> — Sổ Vay / Cho vay (có nút Đã trả 1 chạm)',
    '• <code>/debt add &lt;LENT|BORROWED&gt; | &lt;người&gt; | &lt;số_tiền&gt; | &lt;ví&gt; [| &lt;ghi_chú&gt;] [| &lt;hạn_trả&gt;]</code>',
    '• <code>/ask &lt;câu hỏi&gt;</code> — Hỏi AI phân tích sổ thu chi',
  ].join('\n');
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
  const cmd = rawCmd.toLowerCase().split('@')[0] ?? '';
  const argsText = rest.join(' ').trim();
  const tz = await getTimezone(db);
  const today = todayInTimezone(tz);
  const currentMonth = currentMonthInTimezone(tz);

  try {
    switch (cmd) {
      case '/start':
      case '/help': {
        await tg.sendMessage(chatId, formatHelp());
        return;
      }

      case '/wallet': {
        const parts = argsText.split('|').map((p) => p.trim());
        const name = parts[0];
        const type = parts[1]?.toUpperCase();
        const balanceToken = parts[2];
        if (!name || !type || !['CASH', 'BANK', 'EWALLET', 'OTHER'].includes(type)) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/wallet &lt;tên ví&gt; | &lt;CASH|BANK|EWALLET|OTHER&gt; [| &lt;số dư ban đầu&gt;]</code>\nVí dụ: <code>/wallet Tiền mặt | CASH | 500k</code>',
          );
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
          `Đã tạo ví <b>${escapeHtml(wallet.name)}</b> (${wallet.type})\nSố dư ban đầu: <b>${formatVnd(wallet.openingBalance)}</b>`,
        );
        return;
      }

      case '/wallet_edit': {
        const parts = argsText.split('|').map((p) => p.trim());
        const targetName = parts[0];
        if (!targetName || parts.length < 2) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/wallet_edit &lt;tên_cũ&gt; | &lt;tên_mới|-&gt; | &lt;loại|-&gt; | &lt;số_dư_ban_đầu|-&gt;</code>',
          );
          return;
        }
        const wallet = await findWalletByName(db, targetName, true);
        if (!wallet) {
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
          `Đã cập nhật ví <b>${escapeHtml(updated.name)}</b> (${updated.type})\nSố dư ban đầu: <b>${formatVnd(updated.openingBalance)}</b>`,
        );
        return;
      }

      case '/wallet_archive': {
        if (!argsText) {
          await tg.sendMessage(chatId, 'Cú pháp: <code>/wallet_archive &lt;tên_ví&gt;</code>');
          return;
        }
        const wallet = await findWalletByName(db, argsText, false);
        if (!wallet) {
          throw new AppError('NOT_FOUND', `Không tìm thấy ví đang hoạt động "${argsText}".`);
        }
        const archived = await archiveWallet(db, wallet.id);
        await tg.sendMessage(
          chatId,
          `Đã lưu trữ ví <b>${escapeHtml(archived.name)}</b>.`,
        );
        return;
      }

      case '/wallets':
      case '/balance': {
        const [activeWallets, totalAssets] = await Promise.all([
          listWalletsWithBalances(db, false),
          calculateTotalAssets(db),
        ]);
        if (activeWallets.length === 0) {
          await tg.sendMessage(
            chatId,
            'Chưa có ví nào. Hãy tạo ví đầu tiên bằng lệnh:\n<code>/wallet Tiền mặt | CASH | 0</code>',
          );
          return;
        }
        const activeTotal = activeWallets.reduce((sum, w) => sum + w.balance, 0);
        const archivedDiff = totalAssets - activeTotal;
        const lines = [
          '<b>Số dư các ví hiện tại:</b>',
          '',
          ...activeWallets.map((w) => {
            const negTag = w.balance < 0 ? ' <b>(Âm)</b>' : '';
            return `• <b>${escapeHtml(w.name)}</b> (${w.type}): <code>${formatVnd(w.balance)}</code>${negTag}`;
          }),
          '',
          `<b>Tổng tài sản:</b> <code>${formatVnd(totalAssets)}</code>` +
            (archivedDiff !== 0 ? ' (đã gồm ví lưu trữ còn số dư)' : ''),
        ];
        await tg.sendMessage(chatId, lines.join('\n'));
        return;
      }

      case '/categories': {
        const categories = await listCategories(db);
        const income = categories.filter((c) => c.type === 'INCOME');
        const expense = categories.filter((c) => c.type === 'EXPENSE');
        const lines = [
          '<b>Danh mục THU NHẬP:</b>',
          income.map((c) => `• ${escapeHtml(c.name)}`).join('\n'),
          '',
          '<b>Danh mục CHI TIÊU:</b>',
          expense.map((c) => `• ${escapeHtml(c.name)}`).join('\n'),
        ];
        await tg.sendMessage(chatId, lines.join('\n'));
        return;
      }

      case '/cat_add': {
        const parts = argsText.split('|').map((p) => p.trim());
        const typeToken = parts[0]?.toUpperCase();
        const catName = parts[1];
        if ((typeToken !== 'INCOME' && typeToken !== 'EXPENSE') || !catName) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/cat_add &lt;INCOME|EXPENSE&gt; | &lt;tên danh mục&gt;</code>\nVí dụ: <code>/cat_add EXPENSE | Thú cưng</code>',
          );
          return;
        }
        const cat = await createCategory(db, { name: catName, type: typeToken });
        await tg.sendMessage(
          chatId,
          `Đã thêm danh mục <b>${escapeHtml(cat.name)}</b> (${cat.type}).`,
        );
        return;
      }

      case '/cat_archive': {
        const parts = argsText.split('|').map((p) => p.trim());
        const query = parts[0];
        if (!query) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/cat_archive &lt;tên danh mục&gt; [| &lt;INCOME|EXPENSE&gt;]</code>',
          );
          return;
        }
        let filterType: CategoryType | undefined;
        const typePart = parts[1]?.toUpperCase();
        if (typePart === 'INCOME' || typePart === 'EXPENSE') {
          filterType = typePart;
        } else if (typePart) {
          throw new AppError('VALIDATION_ERROR', 'Loại danh mục phải là INCOME hoặc EXPENSE.');
        }
        const cat = await findCategoryByName(db, query, filterType, false);
        if (!cat) {
          throw new AppError('NOT_FOUND', `Không tìm thấy danh mục đang hoạt động "${query}".`);
        }
        const archived = await archiveCategory(db, cat.id);
        await tg.sendMessage(
          chatId,
          `Đã lưu trữ danh mục <b>${escapeHtml(archived.name)}</b> (${archived.type}).`,
        );
        return;
      }

      case '/today': {
        await tg.sendMessage(
          chatId,
          await renderDayReport(db, today, `Hôm nay (${formatDisplayDate(today)})`),
        );
        return;
      }

      case '/month': {
        const month = argsText ? parseFlexibleMonth(argsText, currentMonth) : currentMonth;
        if (!month) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/month [MM/YYYY | YYYY-MM | tháng trước]</code>\nVí dụ: <code>/month 11/2026</code> hoặc <code>/month tháng trước</code>',
          );
          return;
        }
        const summary = await getPeriodSummary(db, { month });
        await tg.sendMessage(
          chatId,
          formatSummaryMessage(`Tháng ${formatDisplayMonth(month)}`, summary),
        );
        return;
      }

      case '/year': {
        const year = rest[0] && /^\d{4}$/.test(rest[0]) ? rest[0] : today.slice(0, 4);
        const summary = await getPeriodSummary(db, { year });
        await tg.sendMessage(chatId, formatSummaryMessage(`Năm ${year}`, summary));
        return;
      }

      case '/day': {
        const targetDate = argsText ? parseFlexibleDate(argsText, today) : today;
        if (!targetDate) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/day [DD/MM/YYYY | DD/MM | YYYY-MM-DD | hôm qua]</code>\nVí dụ: <code>/day 10/12/2026</code> hoặc <code>/day 10/12</code>',
          );
          return;
        }
        await tg.sendMessage(
          chatId,
          await renderDayReport(db, targetDate, `ngày ${formatDisplayDate(targetDate)}`),
        );
        return;
      }

      case '/report': {
        const parts = argsText.split('|').map((p) => p.trim()).filter(Boolean);
        const fromDate = parts[0] ? parseFlexibleDate(parts[0], today) : null;
        const toDate = parts[1] ? parseFlexibleDate(parts[1], today) : fromDate;
        if (!fromDate || !toDate) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/report &lt;DD/MM/YYYY&gt; [| &lt;DD/MM/YYYY&gt;]</code>\nVí dụ: <code>/report 10/12/2026</code> hoặc <code>/report 01/12/2026 | 12/12/2026</code>',
          );
          return;
        }
        const summary = await getPeriodSummary(db, { fromDate, toDate });
        const label =
          fromDate === toDate
            ? `ngày ${formatDisplayDate(fromDate)}`
            : `từ ${formatDisplayDate(fromDate)} đến ${formatDisplayDate(toDate)}`;
        await tg.sendMessage(chatId, formatSummaryMessage(label, summary));
        return;
      }

      case '/budget': {
        const parts = argsText.split('|').map((p) => p.trim()).filter(Boolean);
        const amountToken = parts[0];
        if (!amountToken) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/budget &lt;số_tiền&gt; [| &lt;tên_danh_mục&gt;] [| &lt;MM/YYYY&gt;]</code>\nVí dụ: <code>/budget 10tr</code> hoặc <code>/budget 3tr | Ăn uống</code>',
          );
          return;
        }
        const amount = parseVietnameseAmount(amountToken);
        if (!amount || amount <= 0) {
          throw new AppError('VALIDATION_ERROR', `Số tiền ngân sách không hợp lệ: "${amountToken}".`);
        }

        let month = currentMonth;
        let categoryQuery = '';
        for (const p of parts.slice(1)) {
          const parsedMonth = parseFlexibleMonth(p, currentMonth);
          if (parsedMonth) {
            month = parsedMonth;
          } else {
            categoryQuery = p;
          }
        }

        let categoryId: string | null = null;
        let label = 'Tổng chi tiêu tháng';

        if (categoryQuery) {
          const cat = await findCategoryByName(db, categoryQuery, 'EXPENSE', true);
          if (!cat) {
            throw new AppError(
              'NOT_FOUND',
              `Không tìm thấy danh mục chi tiêu "${categoryQuery}". Xem danh sách bằng /categories.`,
            );
          }
          categoryId = cat.id;
          label = cat.name;
        }

        const budget = await upsertBudget(db, { month, categoryId, amount });
        await tg.sendMessage(
          chatId,
          `Đã lưu ngân sách <b>${escapeHtml(label)}</b> (${formatDisplayMonth(budget.month)}):\nHạn mức: <b>${formatVnd(budget.amount)}</b> (rev ${budget.revision})`,
        );
        return;
      }

      case '/budgets': {
        const month = argsText ? parseFlexibleMonth(argsText, currentMonth) : currentMonth;
        if (!month) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/budgets [MM/YYYY | YYYY-MM | tháng trước]</code>',
          );
          return;
        }
        const budgets = await listBudgetsWithUsage(db, month);
        if (budgets.length === 0) {
          await tg.sendMessage(
            chatId,
            `Chưa có ngân sách nào cho tháng <b>${formatDisplayMonth(month)}</b>.\nĐặt ngân sách bằng: <code>/budget 10tr</code> hoặc <code>/budget 3tr | Ăn uống</code>`,
          );
          return;
        }
        const lines = [
          `<b>Ngân sách tháng ${formatDisplayMonth(month)}:</b>`,
          '',
          ...budgets.map((b) => {
            const statusText =
              b.status === 'EXCEEDED'
                ? 'VƯỢT HẠN MỨC'
                : b.status === 'REACHED'
                  ? 'Đạt hạn mức'
                  : 'Trong hạn mức';
            const remLabel = b.remaining < 0 ? 'Vượt' : 'Còn';
            return [
              `• <b>${escapeHtml(b.categoryName)}</b> — <i>${statusText}</i> (${b.percentUsed}%)`,
              `  Đã chi: <code>${formatVnd(b.spent)}</code> / <code>${formatVnd(b.amount)}</code>`,
              `  ${remLabel}: <code>${formatVnd(Math.abs(b.remaining))}</code>`,
            ].join('\n');
          }),
        ];
        await tg.sendMessage(chatId, lines.join('\n'));
        return;
      }

      case '/budget_delete': {
        const parts = argsText.split('|').map((p) => p.trim()).filter(Boolean);
        let month = currentMonth;
        let categoryQuery = '';
        for (const p of parts) {
          const parsedMonth = parseFlexibleMonth(p, currentMonth);
          if (parsedMonth) {
            month = parsedMonth;
          } else {
            categoryQuery = p;
          }
        }
        const budgets = await listBudgetsWithUsage(db, month);
        let targetBudget = null;
        if (!categoryQuery) {
          targetBudget = budgets.find((b) => !b.categoryId) ?? null;
        } else {
          const cat = await findCategoryByName(db, categoryQuery, 'EXPENSE', true);
          if (cat) {
            targetBudget = budgets.find((b) => b.categoryId === cat.id) ?? null;
          }
        }
        if (!targetBudget) {
          throw new AppError('NOT_FOUND', `Không tìm thấy ngân sách cần xóa trong tháng ${month}.`);
        }
        await softDeleteBudget(db, targetBudget.id, targetBudget.revision);
        await tg.sendMessage(
          chatId,
          `Đã xóa ngân sách <b>${escapeHtml(targetBudget.categoryName)}</b> (${formatDisplayMonth(month)}).`,
        );
        return;
      }

      case '/recent': {
        const limitRaw = rest[0] ? Number(rest[0]) : 10;
        const limit = Number.isInteger(limitRaw) && limitRaw > 0 && limitRaw <= 30 ? limitRaw : 10;
        const txs = await listTransactions(db, { limit });
        if (txs.length === 0) {
          await tg.sendMessage(chatId, 'Chưa có giao dịch nào được ghi nhận.');
          return;
        }
        await tg.sendMessage(
          chatId,
          formatTransactionList(`${txs.length} giao dịch gần nhất:`, txs) +
            '\n\nDùng <code>/edit &lt;mã_ngắn&gt; ...</code> hoặc <code>/delete &lt;mã_ngắn&gt;</code>.',
        );
        return;
      }

      case '/search': {
        if (!argsText) {
          await tg.sendMessage(chatId, 'Cú pháp: <code>/search &lt;từ khóa ghi chú&gt;</code>');
          return;
        }
        const txs = await listTransactions(db, { search: argsText, limit: 20 });
        if (txs.length === 0) {
          await tg.sendMessage(
            chatId,
            `Không tìm thấy giao dịch nào khớp với "<b>${escapeHtml(argsText)}</b>".`,
          );
          return;
        }
        await tg.sendMessage(
          chatId,
          formatTransactionList(
            `Tìm thấy ${txs.length} giao dịch cho "${escapeHtml(argsText)}":`,
            txs,
          ),
        );
        return;
      }

      case '/edit': {
        const prefix = rest[0]?.trim();
        const editBody = rest.slice(1).join(' ').trim();
        if (!prefix || !editBody) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/edit &lt;mã_ngắn&gt; amount=... date=YYYY-MM-DD note=...</code>\nVí dụ: <code>/edit a1b2c3d4 amount=55k note=ăn trưa</code>',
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
          `<b>Đã cập nhật giao dịch</b> (<code>${updated.id.slice(0, 8)}</code>, rev ${updated.revision})\n` +
            `• ${formatDisplayDate(updated.date)} | <b>${formatVnd(updated.amount)}</b> (${updated.type})\n` +
            (updated.note ? `• Ghi chú: ${escapeHtml(updated.note)}` : ''),
        );
        return;
      }

      case '/delete': {
        const prefix = rest[0]?.trim();
        if (!prefix) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/delete &lt;mã_ngắn&gt;</code> (lấy từ lệnh /recent)',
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
          `Đã xóa mềm giao dịch <code>${tx.id.slice(0, 8)}</code> (${formatDisplayDate(tx.date)} — ${formatVnd(tx.amount)}).\nKhôi phục bằng: <code>/restore ${tx.id.slice(0, 8)}</code>`,
        );
        return;
      }

      case '/restore': {
        const prefix = rest[0]?.trim();
        if (!prefix) {
          await tg.sendMessage(chatId, 'Cú pháp: <code>/restore &lt;mã_ngắn&gt;</code>');
          return;
        }
        const tx = await findTransactionByShortId(db, prefix, true);
        if (!tx) {
          throw new AppError('NOT_FOUND', `Không tìm thấy giao dịch với mã "${prefix}".`);
        }
        const restored = await restoreTransaction(db, tx.id);
        await tg.sendMessage(
          chatId,
          `Đã khôi phục giao dịch <code>${restored.id.slice(0, 8)}</code> (${formatDisplayDate(restored.date)} — ${formatVnd(restored.amount)}, rev ${restored.revision}).`,
        );
        return;
      }

      case '/export': {
        const month = argsText ? parseFlexibleMonth(argsText, currentMonth) : undefined;
        if (argsText && !month) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/export [MM/YYYY | YYYY-MM | tháng trước]</code>',
          );
          return;
        }
        const txs = await listTransactions(db, { month: month ?? undefined });
        if (txs.length === 0) {
          await tg.sendMessage(
            chatId,
            month
              ? `Không có giao dịch nào trong tháng ${month} để xuất.`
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
          `Xuất ${txs.length} giao dịch${month ? ` tháng ${formatDisplayMonth(month)}` : ''} (UTF-8 BOM — mở trực tiếp bằng Excel).`,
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
                'Chưa có lịch giao dịch định kỳ nào.',
                '',
                'Thêm mới bằng cú pháp:',
                '<code>/recurring add &lt;ngày 1-31&gt; | &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên_lịch&gt;</code>',
                'Ví dụ: <code>/recurring add 5 | EXPENSE | 4tr | VCB | Nhà ở | Tiền thuê nhà</code>',
              ].join('\n'),
            );
            return;
          }

          const lines = [
            '<b>Danh sách giao dịch định kỳ hàng tháng:</b>',
            '',
            ...rules.map((r) => {
              const status = r.isActive ? 'Đang bật' : 'Tạm dừng';
              const sign = r.type === 'INCOME' ? '+' : r.type === 'EXPENSE' ? '-' : '⇄';
              const detail =
                r.type === 'TRANSFER'
                  ? `${escapeHtml(r.walletName)} → ${escapeHtml(r.toWalletName)}`
                  : `${escapeHtml(r.categoryName)} (${escapeHtml(r.walletName)})`;
              const lastRun = r.lastRunMonth
                ? ` | Lần cuối: ${formatDisplayMonth(r.lastRunMonth)}`
                : '';
              return `• <code>${r.id.slice(0, 8)}</code> | Ngày ${r.dayOfMonth} | <b>${sign}${formatVnd(r.amount)}</b> | ${escapeHtml(r.name)}\n  ${detail} [${status}${lastRun}]`;
            }),
            '',
            '<i>Lệnh: /recurring add ..., /recurring pause &lt;mã&gt;, /recurring resume &lt;mã&gt;, /recurring delete &lt;mã&gt;, /recurring run</i>',
          ];
          await tg.sendMessage(chatId, lines.join('\n'));
          return;
        }

        if (sub === 'add') {
          if (!subArgs) {
            await tg.sendMessage(
              chatId,
              [
                '<b>Cách thêm lịch định kỳ:</b>',
                '• Tự nhiên: <code>/recurring add ngày 5 tiền thuê nhà 4tr VCB</code>',
                '• Chi tiết: <code>/recurring add &lt;ngày 1-31&gt; | &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên&gt;</code>',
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
                'Cú pháp tự nhiên: <code>/recurring add ngày &lt;1-31&gt; &lt;mô tả giao dịch&gt;</code>\nVí dụ: <code>/recurring add ngày 5 tiền thuê nhà 4tr VCB</code>',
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
            const detail =
              created.type === 'TRANSFER'
                ? `${escapeHtml(created.walletName)} → ${escapeHtml(created.toWalletName)}`
                : `${escapeHtml(created.categoryName)} — ${escapeHtml(created.walletName)}`;
            await tg.sendMessage(
              chatId,
              `<b>Đã tạo lịch định kỳ</b> (<code>${created.id.slice(0, 8)}</code>)\n` +
                `• Ngày ${created.dayOfMonth} hàng tháng | <b>${formatVnd(created.amount)}</b> (${created.type})\n` +
                `• ${escapeHtml(created.name)} (${detail})`,
            );
            return;
          }

          const parts = subArgs.split('|').map((s) => s.trim());
          if (parts.length < 6) {
            await tg.sendMessage(
              chatId,
              'Cú pháp: <code>/recurring add &lt;ngày 1-31&gt; | &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên_lịch&gt;</code>\nVí dụ: <code>/recurring add 5 | EXPENSE | 4tr | VCB | Nhà ở | Tiền thuê nhà</code>',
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
                `Không tìm thấy danh mục ${type} "${parts[4]}".`,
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

          await tg.sendMessage(
            chatId,
            `<b>Đã tạo lịch định kỳ</b> (<code>${created.id.slice(0, 8)}</code>)\n` +
              `• Ngày ${created.dayOfMonth} hàng tháng | <b>${formatVnd(created.amount)}</b> (${created.type})\n` +
              `• ${escapeHtml(created.name)} — ${escapeHtml(created.walletName)}`,
          );
          return;
        }

        if (sub === 'pause' || sub === 'resume' || sub === 'delete') {
          if (!subArgs) {
            await tg.sendMessage(
              chatId,
              `Cú pháp: <code>/recurring ${sub} &lt;mã_ngắn&gt;</code>`,
            );
            return;
          }
          const rule = await findRecurringRuleByShortId(db, subArgs);
          if (!rule) {
            throw new AppError('NOT_FOUND', `Không tìm thấy lịch định kỳ "${subArgs}".`);
          }
          if (sub === 'delete') {
            await deleteRecurringRule(db, rule.id);
            await tg.sendMessage(chatId, `Đã xóa lịch định kỳ <b>${escapeHtml(rule.name)}</b>.`);
          } else {
            const nextActive = sub === 'resume';
            await setRecurringRuleActive(db, rule.id, nextActive);
            await tg.sendMessage(
              chatId,
              `Đã ${nextActive ? 'bật lại' : 'tạm dừng'} lịch định kỳ <b>${escapeHtml(rule.name)}</b>.`,
            );
          }
          return;
        }

        if (sub === 'run') {
          const { created, skipped } = await processDueRecurringRules(db, today);
          if (created.length === 0 && skipped.length === 0) {
            await tg.sendMessage(
              chatId,
              `Không có lịch định kỳ nào đến hạn tính tới ${formatDisplayDate(today)}.`,
            );
            return;
          }
          const lines: string[] = [];
          if (created.length > 0) {
            lines.push(`<b>Đã ghi ${created.length} giao dịch định kỳ:</b>`);
            for (const item of created) {
              lines.push(
                `• <code>${item.transaction.id.slice(0, 8)}</code> | ${formatDisplayDate(item.transaction.date)} | <b>${formatVnd(item.transaction.amount)}</b> | ${escapeHtml(item.rule.name)}`,
              );
            }
          }
          if (skipped.length > 0) {
            if (lines.length > 0) lines.push('');
            lines.push('<b>Chưa thể ghi:</b>');
            for (const item of skipped) {
              lines.push(`• ${escapeHtml(item.rule.name)}: ${escapeHtml(item.reason)}`);
            }
          }
          await tg.sendMessage(chatId, lines.join('\n'));
          return;
        }

        await tg.sendMessage(
          chatId,
          'Lệnh con không hợp lệ. Dùng: <code>/recurring</code>, <code>/recurring add ...</code>, <code>/recurring pause|resume|delete &lt;mã&gt;</code>, hoặc <code>/recurring run</code>.',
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
                'Chưa có mẫu giao dịch nhanh nào.',
                '',
                'Thêm mới bằng cú pháp:',
                '<code>/quick add &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên_mẫu&gt;</code>',
                'Ví dụ: <code>/quick add EXPENSE | 35k | Tiền mặt | Ăn uống | Cà phê sáng</code>',
              ].join('\n'),
            );
            return;
          }

          const lines = [
            '<b>Mẫu giao dịch nhanh (bấm nút bên dưới để ghi):</b>',
            '',
            ...templates.map((t) => {
              const sign = t.type === 'INCOME' ? '+' : t.type === 'EXPENSE' ? '-' : '⇄';
              const detail =
                t.type === 'TRANSFER'
                  ? `${escapeHtml(t.walletName)} → ${escapeHtml(t.toWalletName)}`
                  : `${escapeHtml(t.categoryName)} (${escapeHtml(t.walletName)})`;
              return `• <code>${t.id.slice(0, 8)}</code> | <b>${escapeHtml(t.name)}</b> — ${sign}${formatVnd(t.amount)} | ${detail}`;
            }),
            '',
            '<i>Thêm: /quick add ... | Xóa: /quick delete &lt;mã&gt;</i>',
          ];

          const buttons = templates.map((t) => ({
            text: `${t.name} (${formatVnd(t.amount)})`,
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
                '<b>Cách thêm mẫu nhanh:</b>',
                '• Tự nhiên: <code>/quick add cà phê sáng 35k tiền mặt</code>',
                '• Chi tiết: <code>/quick add &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên&gt;</code>',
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
            const detail =
              created.type === 'TRANSFER'
                ? `${escapeHtml(created.walletName)} → ${escapeHtml(created.toWalletName)}`
                : `${escapeHtml(created.categoryName)} — ${escapeHtml(created.walletName)}`;
            await tg.sendMessage(
              chatId,
              `<b>Đã lưu mẫu nhanh</b> (<code>${created.id.slice(0, 8)}</code>)\n` +
                `• <b>${escapeHtml(created.name)}</b> | <b>${formatVnd(created.amount)}</b> (${created.type})\n` +
                `• ${detail}\n` +
                `• Gõ /quick để bấm ghi nhanh 1 chạm.`,
            );
            return;
          }

          const parts = subArgs.split('|').map((s) => s.trim());
          if (parts.length < 5) {
            await tg.sendMessage(
              chatId,
              'Cú pháp: <code>/quick add &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên_mẫu&gt;</code>\nVí dụ: <code>/quick add EXPENSE | 35k | Tiền mặt | Ăn uống | Cà phê sáng</code>',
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
                `Không tìm thấy danh mục ${type} "${parts[3]}".`,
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

          await tg.sendMessage(
            chatId,
            `<b>Đã lưu mẫu nhanh</b> (<code>${created.id.slice(0, 8)}</code>)\n` +
              `• <b>${escapeHtml(created.name)}</b> | <b>${formatVnd(created.amount)}</b> (${created.type})\n` +
              `• Gõ /quick để bấm ghi nhanh 1 chạm.`,
          );
          return;
        }

        if (sub === 'delete') {
          if (!subArgs) {
            await tg.sendMessage(chatId, 'Cú pháp: <code>/quick delete &lt;mã_ngắn&gt;</code>');
            return;
          }
          const tpl = await findQuickTemplateByShortId(db, subArgs);
          if (!tpl) {
            throw new AppError('NOT_FOUND', `Không tìm thấy mẫu nhanh "${subArgs}".`);
          }
          await deleteQuickTemplate(db, tpl.id);
          await tg.sendMessage(chatId, `Đã xóa mẫu nhanh <b>${escapeHtml(tpl.name)}</b>.`);
          return;
        }

        await tg.sendMessage(
          chatId,
          'Lệnh con không hợp lệ. Dùng: <code>/quick</code>, <code>/quick add ...</code>, hoặc <code>/quick delete &lt;mã&gt;</code>.',
        );
        return;
      }

      case '/ask': {
        if (!argsText) {
          await tg.sendMessage(
            chatId,
            [
              'Cú pháp: <code>/ask &lt;câu hỏi về sổ thu chi&gt;</code>',
              'Ví dụ:',
              '• <code>/ask tháng này ăn uống có tăng so với tháng trước không?</code>',
              '• <code>/ask tuần này khoản nào tốn tiền nhất?</code>',
            ].join('\n'),
          );
          return;
        }
        const answer = await answerFinanceQuestion(db, ai, argsText, today);
        await tg.sendMessage(chatId, escapeHtml(answer));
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
                  ? 'Chưa có khoản vay/cho vay nào.'
                  : 'Hiện không có khoản vay/cho vay nào đang mở.',
                '',
                'Thêm mới bằng cú pháp:',
                '<code>/debt add &lt;LENT|BORROWED&gt; | &lt;tên_người&gt; | &lt;số_tiền&gt; | &lt;ví&gt; [| &lt;ghi_chú&gt;] [| &lt;hạn_trả&gt;]</code>',
                'Ví dụ: <code>/debt add LENT | Minh | 500k | VCB | Ứng tiền ăn</code>',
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
              ? '<b>Toàn bộ sổ Vay / Cho vay:</b>'
              : '<b>Khoản Vay / Cho vay đang mở:</b>',
            '',
            ...debts.map((d) => {
              const dirLabel = d.direction === 'LENT' ? 'Cho vay' : 'Đang vay';
              const statusTag = d.status === 'SETTLED' ? ' [Đã tất toán]' : '';
              const duePart = d.dueDate ? ` | Hạn: ${formatDisplayDate(d.dueDate)}` : '';
              const notePart = d.note ? ` — ${escapeHtml(d.note)}` : '';
              return `• <code>${d.id.slice(0, 8)}</code> | <b>${dirLabel}</b> ${escapeHtml(d.person)}: <b>${formatVnd(d.amount)}</b> (${escapeHtml(d.walletName)}${duePart})${notePart}${statusTag}`;
            }),
          ];

          if (totalLent > 0 || totalBorrowed > 0) {
            lines.push('');
            if (totalLent > 0) lines.push(`• Tổng đang cho vay: <code>${formatVnd(totalLent)}</code>`);
            if (totalBorrowed > 0) lines.push(`• Tổng đang đi vay: <code>${formatVnd(totalBorrowed)}</code>`);
          }

          lines.push(
            '',
            '<i>Lệnh: /debt add ..., /debt settle &lt;mã&gt;, /debt delete &lt;mã&gt;, /debt all</i>',
          );

          const openDebts = debts.filter((d) => d.status === 'OPEN').slice(0, 10);
          const buttons = openDebts.map((d) => ({
            text: `Đã trả: ${d.person} (${formatVnd(d.amount)})`,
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
              'Cú pháp: <code>/debt add &lt;LENT|BORROWED&gt; | &lt;tên_người&gt; | &lt;số_tiền&gt; | &lt;ví&gt; [| &lt;ghi_chú&gt;] [| &lt;hạn_trả&gt;]</code>\nVí dụ: <code>/debt add LENT | Minh | 500k | VCB | Ứng tiền ăn</code>',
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

          const dirLabel = created.direction === 'LENT' ? 'Cho vay / Ứng trước' : 'Đi vay';
          await tg.sendMessage(
            chatId,
            `<b>Đã ghi sổ ${dirLabel}</b> (<code>${created.id.slice(0, 8)}</code>)\n` +
              `• Đối tượng: <b>${escapeHtml(created.person)}</b>\n` +
              `• Số tiền: <b>${formatVnd(created.amount)}</b> (${escapeHtml(created.walletName)})\n` +
              (created.dueDate ? `• Hạn trả: <code>${formatDisplayDate(created.dueDate)}</code>\n` : '') +
              (created.note ? `• Ghi chú: ${escapeHtml(created.note)}` : ''),
          );
          return;
        }

        if (sub === 'settle') {
          if (!subArgs) {
            await tg.sendMessage(chatId, 'Cú pháp: <code>/debt settle &lt;mã_ngắn&gt;</code>');
            return;
          }
          const debt = await findDebtByShortId(db, subArgs);
          if (!debt) {
            throw new AppError('NOT_FOUND', `Không tìm thấy khoản vay/nợ "${subArgs}".`);
          }
          const { transaction } = await settleDebt(db, debt.id, today);
          await tg.sendMessage(
            chatId,
            `<b>Đã tất toán khoản ${debt.direction === 'LENT' ? 'cho vay' : 'đi vay'} với ${escapeHtml(debt.person)}</b>\n` +
              `• Đã tự ghi giao dịch ${transaction.type} <b>${formatVnd(transaction.amount)}</b> (<code>${transaction.id.slice(0, 8)}</code>) vào ví <b>${escapeHtml(debt.walletName)}</b>.`,
          );
          return;
        }

        if (sub === 'delete') {
          if (!subArgs) {
            await tg.sendMessage(chatId, 'Cú pháp: <code>/debt delete &lt;mã_ngắn&gt;</code>');
            return;
          }
          const debt = await findDebtByShortId(db, subArgs);
          if (!debt) {
            throw new AppError('NOT_FOUND', `Không tìm thấy khoản vay/nợ "${subArgs}".`);
          }
          await deleteDebt(db, debt.id);
          await tg.sendMessage(
            chatId,
            `Đã xóa khoản vay/nợ với <b>${escapeHtml(debt.person)}</b> (${formatVnd(debt.amount)}).`,
          );
          return;
        }

        await tg.sendMessage(
          chatId,
          'Lệnh con không hợp lệ. Dùng: <code>/debt</code>, <code>/debt all</code>, <code>/debt add ...</code>, <code>/debt settle &lt;mã&gt;</code>, hoặc <code>/debt delete &lt;mã&gt;</code>.',
        );
        return;
      }

      default: {
        await tg.sendMessage(
          chatId,
          `Không nhận diện được lệnh <code>${escapeHtml(cmd)}</code>. Gõ /help để xem hướng dẫn.`,
        );
      }
    }
  } catch (err) {
    const message =
      err instanceof AppError
        ? err.message
        : 'Đã có lỗi khi xử lý lệnh. Vui lòng thử lại.';
    await tg.sendMessage(chatId, `<b>Lỗi:</b> ${escapeHtml(message)}`);
  }
}

async function renderDayReport(
  db: D1Database,
  targetDate: string,
  title: string,
): Promise<string> {
  const [summary, txs] = await Promise.all([
    getPeriodSummary(db, { fromDate: targetDate, toDate: targetDate }),
    listTransactions(db, { fromDate: targetDate, toDate: targetDate, limit: 50 }),
  ]);

  const sections = [formatSummaryMessage(title, summary)];
  if (txs.length > 0) {
    sections.push(
      '',
      formatTransactionList(
        `Chi tiết giao dịch ngày ${formatDisplayDate(targetDate)} (${txs.length}):`,
        txs,
      ),
    );
  }
  return sections.join('\n');
}

function formatTransactionList(
  title: string,
  txs: Awaited<ReturnType<typeof listTransactions>>,
): string {
  const lines = [
    `<b>${title}</b>`,
    '',
    ...txs.map((t) => {
      const shortId = t.id.slice(0, 8);
      const sign = t.type === 'INCOME' ? '+' : t.type === 'EXPENSE' ? '-' : '⇄';
      const detail =
        t.type === 'TRANSFER'
          ? `${escapeHtml(t.walletName)} → ${escapeHtml(t.toWalletName)}`
          : `${escapeHtml(t.categoryName)} (${escapeHtml(t.walletName)})`;
      const notePart = t.note ? ` — ${escapeHtml(t.note)}` : '';
      return `• <code>${shortId}</code> | ${formatDisplayDate(t.date)} | <b>${sign}${formatVnd(t.amount)}</b>\n  ${detail}${notePart}`;
    }),
  ];
  return lines.join('\n');
}

function formatSummaryMessage(
  title: string,
  summary: Awaited<ReturnType<typeof getPeriodSummary>>,
): string {
  const lines = [
    `<b>Tổng kết ${escapeHtml(title)}:</b>`,
    '',
    `• Thu nhập: <code>+${formatVnd(summary.totalIncome)}</code>`,
    `• Chi tiêu: <code>-${formatVnd(summary.totalExpense)}</code>`,
    `• Chênh lệch: <code>${summary.net >= 0 ? '+' : ''}${formatVnd(summary.net)}</code>`,
    `• Số giao dịch: <b>${summary.count}</b>`,
  ];

  const expenses = summary.byCategory.filter((item) => item.type === 'EXPENSE');
  if (expenses.length > 0) {
    lines.push('', '<b>Chi tiêu theo danh mục:</b>');
    for (const item of expenses) {
      lines.push(`• ${escapeHtml(item.categoryName)}: <code>${formatVnd(item.total)}</code>`);
    }
  }

  const incomes = summary.byCategory.filter((item) => item.type === 'INCOME');
  if (incomes.length > 0) {
    lines.push('', '<b>Thu nhập theo danh mục:</b>');
    for (const item of incomes) {
      lines.push(`• ${escapeHtml(item.categoryName)}: <code>+${formatVnd(item.total)}</code>`);
    }
  }

  return lines.join('\n');
}

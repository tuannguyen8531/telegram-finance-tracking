import { listBudgetsWithUsage, softDeleteBudget, upsertBudget } from '../db/budgets';
import {
  archiveCategory,
  createCategory,
  findCategoryByName,
  listCategories,
} from '../db/categories';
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
  listWalletsWithBalances,
  updateWallet,
} from '../db/wallets';
import { AppError } from '../errors';
import type { CategoryType } from '../types';
import {
  currentMonthInTimezone,
  isValidCalendarDate,
  isValidMonth,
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
    '• Hoặc gửi trực tiếp <b>ảnh hóa đơn / biên lai chuyển khoản</b> (có thể kèm chú thích)',
    '',
    '<b>2. Quản lý ví:</b>',
    '• <code>/wallet &lt;tên&gt; &lt;CASH|BANK|EWALLET|OTHER&gt; [số_dư]</code>',
    '• <code>/wallets</code> hoặc <code>/balance</code> — Số dư ví &amp; tổng tài sản',
    '• <code>/wallet_edit &lt;tên_cũ&gt; | &lt;tên_mới|-&gt; | &lt;loại|-&gt; | &lt;số_dư|-&gt;</code>',
    '• <code>/wallet_archive &lt;tên_ví&gt;</code> — Lưu trữ ví (số dư phải = 0)',
    '',
    '<b>3. Quản lý danh mục:</b>',
    '• <code>/categories</code> — Xem danh mục thu/chi',
    '• <code>/cat_add &lt;INCOME|EXPENSE&gt; &lt;tên&gt;</code>',
    '• <code>/cat_archive &lt;tên&gt; [INCOME|EXPENSE]</code>',
    '',
    '<b>4. Thống kê &amp; Ngân sách:</b>',
    '• <code>/today</code> | <code>/month [YYYY-MM]</code> | <code>/year [YYYY]</code>',
    '• <code>/report &lt;YYYY-MM-DD&gt; &lt;YYYY-MM-DD&gt;</code> — Theo khoảng ngày',
    '• <code>/budget &lt;số_tiền&gt; [danh_mục] [YYYY-MM]</code>',
    '• <code>/budgets [YYYY-MM]</code> | <code>/budget_delete [danh_mục] [YYYY-MM]</code>',
    '',
    '<b>5. Tra cứu, sửa, xóa &amp; xuất Excel (CSV):</b>',
    '• <code>/recent [số_lượng]</code> | <code>/search &lt;từ_khóa&gt;</code>',
    '• <code>/edit &lt;mã_ngắn&gt; amount=... date=YYYY-MM-DD note=...</code>',
    '• <code>/delete &lt;mã_ngắn&gt;</code> | <code>/restore &lt;mã_ngắn&gt;</code>',
    '• <code>/export [YYYY-MM]</code> — Xuất tệp CSV (mở đẹp bằng Excel)',
  ].join('\n');
}

function parseEditArgs(
  rawArgs: string,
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
      result.date = value;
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
        const tokens = argsText.split(/\s+/).filter(Boolean);
        const typeIdx = tokens.findIndex((t) =>
          ['CASH', 'BANK', 'EWALLET', 'OTHER'].includes(t.toUpperCase()),
        );
        if (typeIdx <= 0) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/wallet &lt;tên ví&gt; &lt;CASH|BANK|EWALLET|OTHER&gt; [số dư ban đầu]</code>\nVí dụ: <code>/wallet Tiền mặt CASH 500k</code>',
          );
          return;
        }
        const name = tokens.slice(0, typeIdx).join(' ');
        const type = tokens[typeIdx]!.toUpperCase();
        const balanceToken = tokens[typeIdx + 1];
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
            'Chưa có ví nào. Hãy tạo ví đầu tiên bằng lệnh:\n<code>/wallet Tiền mặt CASH 0</code>',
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
        const typeToken = rest[0]?.toUpperCase();
        const catName = rest.slice(1).join(' ').trim();
        if ((typeToken !== 'INCOME' && typeToken !== 'EXPENSE') || !catName) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/cat_add &lt;INCOME|EXPENSE&gt; &lt;tên danh mục&gt;</code>',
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
        if (!argsText) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/cat_archive &lt;tên danh mục&gt; [INCOME|EXPENSE]</code>',
          );
          return;
        }
        const tokens = rest.slice();
        let filterType: CategoryType | undefined;
        const lastUpper = tokens[tokens.length - 1]?.toUpperCase();
        if (lastUpper === 'INCOME' || lastUpper === 'EXPENSE') {
          filterType = lastUpper;
          tokens.pop();
        }
        const query = tokens.join(' ').trim();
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
        const summary = await getPeriodSummary(db, { date: today });
        await tg.sendMessage(chatId, formatSummaryMessage(`Hôm nay (${today})`, summary));
        return;
      }

      case '/month': {
        const month = rest[0] && isValidMonth(rest[0]) ? rest[0] : currentMonth;
        const summary = await getPeriodSummary(db, { month });
        await tg.sendMessage(chatId, formatSummaryMessage(`Tháng ${month}`, summary));
        return;
      }

      case '/year': {
        const year = rest[0] && /^\d{4}$/.test(rest[0]) ? rest[0] : today.slice(0, 4);
        const summary = await getPeriodSummary(db, { year });
        await tg.sendMessage(chatId, formatSummaryMessage(`Năm ${year}`, summary));
        return;
      }

      case '/report': {
        const [fromDate, toDate] = rest;
        if (
          !fromDate ||
          !toDate ||
          !isValidCalendarDate(fromDate) ||
          !isValidCalendarDate(toDate)
        ) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/report &lt;YYYY-MM-DD&gt; &lt;YYYY-MM-DD&gt;</code>\nVí dụ: <code>/report 2026-12-01 2026-12-11</code>',
          );
          return;
        }
        const summary = await getPeriodSummary(db, { fromDate, toDate });
        await tg.sendMessage(
          chatId,
          formatSummaryMessage(`từ ${fromDate} đến ${toDate}`, summary),
        );
        return;
      }

      case '/budget': {
        const tokens = argsText.split(/\s+/).filter(Boolean);
        const amountToken = tokens[0];
        if (!amountToken) {
          await tg.sendMessage(
            chatId,
            'Cú pháp: <code>/budget &lt;số_tiền&gt; [tên_danh_mục] [YYYY-MM]</code>\nVí dụ: <code>/budget 10tr</code> hoặc <code>/budget 3tr Ăn uống</code>',
          );
          return;
        }
        const amount = parseVietnameseAmount(amountToken);
        if (!amount || amount <= 0) {
          throw new AppError('VALIDATION_ERROR', `Số tiền ngân sách không hợp lệ: "${amountToken}".`);
        }

        let month = currentMonth;
        const remainingTokens = tokens.slice(1);
        const lastToken = remainingTokens[remainingTokens.length - 1];
        if (lastToken && isValidMonth(lastToken)) {
          month = lastToken;
          remainingTokens.pop();
        }

        const categoryQuery = remainingTokens.join(' ').trim();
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
          `Đã lưu ngân sách <b>${escapeHtml(label)}</b> (${budget.month}):\nHạn mức: <b>${formatVnd(budget.amount)}</b> (rev ${budget.revision})`,
        );
        return;
      }

      case '/budgets': {
        const month = rest[0] && isValidMonth(rest[0]) ? rest[0] : currentMonth;
        const budgets = await listBudgetsWithUsage(db, month);
        if (budgets.length === 0) {
          await tg.sendMessage(
            chatId,
            `Chưa có ngân sách nào cho tháng <b>${month}</b>.\nĐặt ngân sách bằng: <code>/budget 10tr</code> hoặc <code>/budget 3tr Ăn uống</code>`,
          );
          return;
        }
        const lines = [
          `<b>Ngân sách tháng ${month}:</b>`,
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
        const tokens = rest.slice();
        let month = currentMonth;
        const lastToken = tokens[tokens.length - 1];
        if (lastToken && isValidMonth(lastToken)) {
          month = lastToken;
          tokens.pop();
        }
        const categoryQuery = tokens.join(' ').trim();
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
          `Đã xóa ngân sách <b>${escapeHtml(targetBudget.categoryName)}</b> (${month}).`,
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
        const patch = parseEditArgs(editBody);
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
            `• ${updated.date} | <b>${formatVnd(updated.amount)}</b> (${updated.type})\n` +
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
          `Đã xóa mềm giao dịch <code>${tx.id.slice(0, 8)}</code> (${tx.date} — ${formatVnd(tx.amount)}).\nKhôi phục bằng: <code>/restore ${tx.id.slice(0, 8)}</code>`,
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
          `Đã khôi phục giao dịch <code>${restored.id.slice(0, 8)}</code> (${restored.date} — ${formatVnd(restored.amount)}, rev ${restored.revision}).`,
        );
        return;
      }

      case '/export': {
        const month = rest[0] && isValidMonth(rest[0]) ? rest[0] : undefined;
        const txs = await listTransactions(db, { month });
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
          `Xuất ${txs.length} giao dịch${month ? ` tháng ${month}` : ''} (UTF-8 BOM — mở trực tiếp bằng Excel).`,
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
      return `• <code>${shortId}</code> | ${t.date} | <b>${sign}${formatVnd(t.amount)}</b>\n  ${detail}${notePart}`;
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

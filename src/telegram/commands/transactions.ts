import {
  findTransactionByShortId,
  listTransactions,
  restoreTransaction,
  softDeleteTransaction,
  updateTransaction,
} from '../../db/transactions';
import { AppError } from '../../errors';
import {
  formatDisplayMonth,
  parseFlexibleDate,
  parseFlexibleMonth,
} from '../../utils/datetime';
import { buildCsv, parseVietnameseAmount } from '../../utils/format';
import { transactionCode, transactionList } from '../messages';
import { sendBrowser } from '../pagination';
import type { CommandContext } from './context';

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

export async function handleReportCommand(ctx: CommandContext): Promise<void> {
  const { db, tg, chatId, cmd, rest, argsText, today, currentMonth } = ctx;

  switch (cmd) {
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
  }
}

export async function handleEditCommand(ctx: CommandContext): Promise<void> {
  const { db, tg, chatId, rest, today } = ctx;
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
}

export async function handleDeleteCommand(ctx: CommandContext): Promise<void> {
  const { db, tg, chatId, rest } = ctx;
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
}

export async function handleRestoreCommand(ctx: CommandContext): Promise<void> {
  const { db, tg, chatId, rest } = ctx;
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
}

export async function handleExportCommand(ctx: CommandContext): Promise<void> {
  const { db, tg, chatId, argsText, today, currentMonth } = ctx;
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
  const sent = await tg.sendDocument(
    chatId,
    filename,
    csv,
    `Xuất ${txs.length} giao dịch${month ? ` tháng ${formatDisplayMonth(month)}` : ''} (mở bằng Excel).`,
  );
  if (!sent) {
    await tg.sendMessage(chatId, 'Không thể gửi tệp CSV qua Telegram. Vui lòng thử lại sau.');
  }
}

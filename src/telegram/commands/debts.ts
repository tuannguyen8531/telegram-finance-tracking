import {
  createDebt,
  deleteDebt,
  findDebtByShortId,
  listDebts,
  settleDebt,
} from '../../db/debts';
import { findWalletByName } from '../../db/wallets';
import { AppError } from '../../errors';
import { parseFlexibleDate } from '../../utils/datetime';
import { formatVnd, parseVietnameseAmount } from '../../utils/format';
import { chunkButtons } from '../drafts';
import { debtText, settlement } from '../messages';
import type { CommandContext } from './context';

export async function handleDebtCommand(ctx: CommandContext): Promise<void> {
  const { db, tg, chatId, rest, argsText, today } = ctx;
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
      'Lệnh: /debt add ..., /debt settle <mã> [tx], /debt delete <mã>, /debt all',
    );

    const openDebts = debts.filter((d) => d.status === 'OPEN').slice(0, 10);
    const buttons = openDebts.map((d) => ({
      text: `${d.direction === 'LENT' ? 'Thu hồi' : 'Trả nợ'}: ${d.person} (${formatVnd(d.amount)})`,
      callback_data: `ds:${d.id}`,
    }));
    const rows = chunkButtons(buttons, 2);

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
    const settleTokens = subArgs.split(/\s+/).filter(Boolean);
    const shortId = settleTokens[0];
    if (!shortId) {
      await tg.sendMessage(
        chatId,
        'Cú pháp: /debt settle <mã> [tx]\nMặc định chỉ đánh dấu hoàn tất (không đổi số dư ví). Thêm "tx" nếu muốn ghi giao dịch vào ví.',
      );
      return;
    }
    const flag = settleTokens[1]?.toLowerCase();
    const recordTransaction = flag === 'tx' || flag === 'vi' || flag === 'ví' || flag === 'gd';
    const debt = await findDebtByShortId(db, shortId);
    if (!debt) {
      throw new AppError('NOT_FOUND', `Không tìm thấy khoản vay "${shortId}".`);
    }
    const { debt: settled, transaction } = await settleDebt(db, debt.id, today, {
      recordTransaction,
    });
    const sent = await tg.sendMessage(chatId, settlement(settled, transaction)).catch(() => null);
    if (sent === null) {
      await tg.sendMessage(
        chatId,
        transaction
          ? 'Đã tất toán và ghi giao dịch. Xem giao dịch bằng /recent.'
          : 'Đã đánh dấu hoàn tất khoản vay/cho vay.',
      );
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
}

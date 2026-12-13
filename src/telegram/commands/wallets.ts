import { getDefaultWalletId, setDefaultWalletId } from '../../db/settings';
import {
  archiveWallet,
  calculateTotalAssets,
  createWallet,
  findWalletByName,
  listWalletsWithBalances,
  updateWallet,
} from '../../db/wallets';
import { AppError } from '../../errors';
import { formatVnd, normalizeVietnamese, parseVietnameseAmount } from '../../utils/format';
import { actionHelp, managementButtons } from '../management';
import { walletTypes } from '../messages';
import type { CommandContext } from './context';

export async function handleWalletCommand(ctx: CommandContext): Promise<void> {
  const { db, tg, chatId, cmd, argsText, today } = ctx;

  switch (cmd) {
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
  }
}

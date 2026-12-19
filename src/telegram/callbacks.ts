import { listBudgetsForMonths } from '../db/budgets';
import { listCategories } from '../db/categories';
import { findDebtById, settleDebt } from '../db/debts';
import {
  cancelPendingAction,
  createPendingAction,
  getPendingAction,
  pendingConfirmation,
  pruneExpiredPendingActions,
  takeIntentChoice,
  updatePendingAction,
} from '../db/pending';
import { getTimezone } from '../db/settings';
import { findQuickTemplateById } from '../db/templates';
import { createTransactionsBatch } from '../db/transactions';
import { findWalletById, listWallets, listWalletsWithBalances } from '../db/wallets';
import { AppError } from '../errors';
import type {
  AppEnv,
  ParsedTransactionDraft,
  PendingBatchTransactions,
} from '../types';
import { newId } from '../utils/crypto';
import { todayInTimezone } from '../utils/datetime';
import { formatVnd } from '../utils/format';
import type { InlineKeyboardButton, TelegramClient } from './client';
import { buildPreviewKeyboard, chunkButtons, draftStatus } from './drafts';
import { helpPage } from './help';
import { managementPrompt, walletEditPrompt } from './management';
import {
  budgetText,
  preview as formatBatchDraftPreview,
  settlement,
  transactionList,
  warnBudget,
} from './messages';
import { navigateBrowser } from './pagination';
import { routeText } from './text';
import type { TelegramUpdate } from './types';

export async function handleCallbackQuery(
  env: AppEnv,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  tg: TelegramClient,
  cb: NonNullable<TelegramUpdate['callback_query']>,
): Promise<void> {
  const chatId = cb.message ? String(cb.message.chat.id) : '';
  const messageId = cb.message?.message_id;
  const data = cb.data ?? '';

  if (!chatId || !messageId) {
    await tg.answerCallbackQuery(cb.id);
    return;
  }

  const [action, token, param] = data.split(':');
  if (!token) {
    await tg.answerCallbackQuery(cb.id, 'Yêu cầu không hợp lệ.');
    return;
  }

  if (action === 'intent' && (param === 'add' || param === 'ask')) {
    const input = await takeIntentChoice(env.DB, token, chatId);
    if (!input) {
      await tg.answerCallbackQuery(cb.id, 'Lựa chọn đã hết hạn hoặc đã được xử lý.');
      return;
    }
    // The choice was already consumed. A failed UI acknowledgement must not lose it.
    await Promise.allSettled([
      tg.answerCallbackQuery(cb.id),
      tg.editMessageText(chatId, messageId, param === 'ask' ? 'Đã chọn hỏi về sổ.' : 'Đã chọn ghi giao dịch.'),
    ]);
    await routeText(env, ctx, tg, chatId, input.text, param, param === 'ask' ? input.repliedToId : undefined);
    return;
  }

  if (action === 'manage') {
    if (token === '/wallet edit') {
      if (!param) {
        const wallets = await listWallets(env.DB);
        if (wallets.length === 0) {
          await tg.answerCallbackQuery(cb.id, 'Chưa có ví nào để sửa.');
          return;
        }
        const buttons: InlineKeyboardButton[] = wallets.map((w) => ({
          text: w.name,
          callback_data: `manage:/wallet edit:${w.id}`,
        }));
        await tg.answerCallbackQuery(cb.id);
        await tg.sendMessage(chatId, 'Chọn ví cần sửa', {
          inlineKeyboard: chunkButtons(buttons, 2),
        });
        return;
      }
      const target = await findWalletById(env.DB, param);
      if (!target) {
        await tg.answerCallbackQuery(cb.id, 'Không tìm thấy ví.');
        return;
      }
      const prompt = walletEditPrompt(target.name);
      await tg.answerCallbackQuery(cb.id, `Đã chọn ví ${target.name}`);
      await tg.sendMessage(chatId, prompt.text, { replyPlaceholder: prompt.placeholder });
      return;
    }

    const prompt = managementPrompt(token, param);
    await tg.answerCallbackQuery(cb.id, prompt ? undefined : 'Thao tác không hợp lệ.');
    if (prompt) await tg.sendMessage(chatId, prompt.text, { replyPlaceholder: prompt.placeholder });
    return;
  }

  if (action === 'pg') {
    await navigateBrowser(env.DB, tg, chatId, messageId, cb.id, data, cb.message?.text);
    return;
  }

  if (action === 'help') {
    const page = helpPage(token);
    await tg.answerCallbackQuery(cb.id);
    await tg.editMessageText(chatId, messageId, page.text, { inlineKeyboard: page.inlineKeyboard });
    return;
  }

  if (action === 'cancel') {
    if (!await cancelPendingAction(env.DB, token, chatId)) {
      await tg.answerCallbackQuery(cb.id, await draftStatus(env.DB, token, chatId));
      return;
    }
    await tg.answerCallbackQuery(cb.id, 'Đã hủy bản nháp.');
    await tg.editMessageText(chatId, messageId, 'Đã hủy bản nháp.');
    return;
  }

  if (action === 'ds') {
    const debt = await findDebtById(env.DB, token);
    if (!debt) {
      await tg.answerCallbackQuery(cb.id, 'Không tìm thấy khoản vay.');
      return;
    }
    if (debt.status === 'SETTLED') {
      await tg.answerCallbackQuery(cb.id, 'Khoản này đã được đánh dấu hoàn tất trước đó.');
      return;
    }
    const txActionLabel =
      debt.direction === 'LENT'
        ? 'Tất toán & cộng ví'
        : 'Tất toán & trừ ví';
    const summaryLine = `${debt.direction === 'LENT' ? 'Thu hồi khoản cho vay từ' : 'Trả nợ cho'} ${debt.person} (${formatVnd(debt.amount)} · ví ${debt.walletName})`;
    await Promise.allSettled([
      tg.answerCallbackQuery(cb.id, 'Chọn cách tất toán.'),
      tg.sendMessage(
        chatId,
        [
          `Xác nhận tất toán: ${summaryLine}`,
          '',
          '• Chỉ đánh dấu xong: không tạo giao dịch, giữ nguyên số dư ví.',
          `• ${txActionLabel}: đánh dấu xong và ghi giao dịch vào ví (chỉ dùng nếu đã ghi chi/ứng trước đó).`,
        ].join('\n'),
        {
          inlineKeyboard: [
            [{ text: 'Chỉ đánh dấu xong', callback_data: `dso:${debt.id}` }],
            [{ text: txActionLabel, callback_data: `dst:${debt.id}` }],
            [{ text: 'Hủy', callback_data: `dsc:${debt.id}` }],
          ],
        },
      ),
    ]);
    return;
  }

  if (action === 'dso' || action === 'dst') {
    const recordTransaction = action === 'dst';
    let result;
    try {
      const today = todayInTimezone(await getTimezone(env.DB));
      result = await settleDebt(env.DB, token, today, { recordTransaction });
    } catch (err) {
      await tg.answerCallbackQuery(
        cb.id,
        err instanceof AppError ? err.message : 'Hãy kiểm tra /debt trước khi thử lại.',
      );
      return;
    }
    const text = settlement(result.debt, result.transaction);
    await Promise.allSettled([
      tg.answerCallbackQuery(
        cb.id,
        recordTransaction ? 'Đã tất toán và ghi giao dịch.' : 'Đã đánh dấu hoàn tất.',
      ),
      tg.editMessageText(chatId, messageId, text),
    ]);
    return;
  }

  if (action === 'dsc') {
    await Promise.allSettled([
      tg.answerCallbackQuery(cb.id, 'Đã hủy.'),
      tg.editMessageText(chatId, messageId, 'Đã hủy thao tác tất toán.'),
    ]);
    return;
  }

  if (action === 'qt') {
    const tpl = await findQuickTemplateById(env.DB, token);
    if (!tpl) {
      await tg.answerCallbackQuery(cb.id, 'Mẫu nhanh không còn tồn tại.');
      return;
    }

    const tz = await getTimezone(env.DB);
    const today = todayInTimezone(tz);
    const draft: ParsedTransactionDraft & { requestId: string } = {
      type: tpl.type,
      amount: tpl.amount,
      date: today,
      walletId: tpl.walletId,
      walletName: tpl.walletName,
      toWalletId: tpl.toWalletId,
      toWalletName: tpl.toWalletName,
      categoryId: tpl.categoryId,
      categoryName: tpl.categoryName,
      note: tpl.note || tpl.name,
      source: 'fallback',
      requestId: newId(),
    };

    const pendingPayload: PendingBatchTransactions = { drafts: [draft] };
    const pendingToken = await createPendingAction(
      env.DB,
      chatId,
      'CREATE_TRANSACTION',
      pendingPayload,
    );
    ctx.waitUntil(pruneExpiredPendingActions(env.DB));

    await tg.answerCallbackQuery(cb.id, `Đã chọn mẫu: ${tpl.name}`);
    const previewMsgId = await tg.sendMessage(chatId, formatBatchDraftPreview([draft]), {
      inlineKeyboard: buildPreviewKeyboard(pendingToken, [draft]),
    });
    if (previewMsgId !== null) {
      await updatePendingAction(env.DB, pendingToken, chatId, {
        ...pendingPayload,
        previewMessageId: previewMsgId,
      });
    }
    return;
  }

  if (action === 'ew' || action === 'etw' || action === 'ec' || action === 'bk') {
    const pending = await getPendingAction<PendingBatchTransactions>(env.DB, token, chatId);
    const draft = pending?.payload.drafts[0];
    if (!pending || !draft) {
      await tg.answerCallbackQuery(cb.id, await draftStatus(env.DB, token, chatId));
      return;
    }

    const drafts = pending.payload.drafts;

    if (action === 'bk') {
      await tg.answerCallbackQuery(cb.id);
      await tg.editMessageText(chatId, messageId, formatBatchDraftPreview(drafts), {
        inlineKeyboard: buildPreviewKeyboard(token, drafts),
      });
      return;
    }

    if (action === 'ew' || action === 'etw') {
      const wallets = await listWallets(env.DB);
      const selectAction = action === 'etw' ? 'stw' : 'sw';
      const buttons: InlineKeyboardButton[] = wallets.map((w, idx) => {
        const isCurrent =
          action === 'etw' ? w.id === draft.toWalletId : w.id === draft.walletId;
        return {
          text: isCurrent ? `${w.name} (đang chọn)` : w.name,
          callback_data: `${selectAction}:${token}:${idx}`,
        };
      });
      const label = action === 'etw' ? 'Chọn ví đích mới:' : 'Chọn ví mới:';
      await tg.answerCallbackQuery(cb.id);
      await tg.editMessageText(chatId, messageId, `${label}`, {
        inlineKeyboard: [
          ...chunkButtons(buttons, 2),
          [{ text: 'Quay lại', callback_data: `bk:${token}` }],
        ],
      });
      return;
    }

    if (action === 'ec') {
      if (draft.type === 'TRANSFER') {
        await tg.answerCallbackQuery(cb.id, 'Giao dịch chuyển ví không có danh mục.');
        return;
      }
      const categories = await listCategories(env.DB, { type: draft.type });
      const buttons: InlineKeyboardButton[] = categories.map((cat, idx) => ({
        text: cat.id === draft.categoryId ? `${cat.name} (đang chọn)` : cat.name,
        callback_data: `sc:${token}:${idx}`,
      }));
      await tg.answerCallbackQuery(cb.id);
      await tg.editMessageText(chatId, messageId, 'Chọn danh mục mới', {
        inlineKeyboard: [
          ...chunkButtons(buttons, 2),
          [{ text: 'Quay lại', callback_data: `bk:${token}` }],
        ],
      });
      return;
    }
  }

  if (action === 'sw' || action === 'stw' || action === 'sc') {
    const pending = await getPendingAction<PendingBatchTransactions>(env.DB, token, chatId);
    const draft = pending?.payload.drafts[0];
    if (!pending || !draft) {
      await tg.answerCallbackQuery(cb.id, await draftStatus(env.DB, token, chatId));
      return;
    }

    const idx = Number(param);
    const drafts = pending.payload.drafts;

    if (!Number.isInteger(idx) || idx < 0) {
      await tg.answerCallbackQuery(cb.id, 'Lựa chọn không hợp lệ.');
      return;
    }

    if (action === 'sw' || action === 'stw') {
      const wallets = await listWallets(env.DB);
      const chosen = wallets[idx];
      if (!chosen) {
        await tg.answerCallbackQuery(cb.id, 'Không tìm thấy ví.');
        return;
      }
      if (draft.type === 'TRANSFER') {
        if (action === 'sw' && chosen.id === draft.toWalletId) {
          await tg.answerCallbackQuery(cb.id, 'Ví nguồn không được trùng ví đích.');
          return;
        }
        if (action === 'stw' && chosen.id === draft.walletId) {
          await tg.answerCallbackQuery(cb.id, 'Ví đích không được trùng ví nguồn.');
          return;
        }
      }
      if (action === 'stw') {
        draft.toWalletId = chosen.id;
        draft.toWalletName = chosen.name;
      } else {
        draft.walletId = chosen.id;
        draft.walletName = chosen.name;
      }
      if (!await updatePendingAction(env.DB, token, chatId, {
        ...pending.payload,
        previewMessageId: messageId,
      })) {
        await tg.answerCallbackQuery(cb.id, await draftStatus(env.DB, token, chatId));
        return;
      }
      await tg.answerCallbackQuery(cb.id, `Đã đổi sang ví ${chosen.name}`);
      await tg.editMessageText(chatId, messageId, formatBatchDraftPreview(drafts), {
        inlineKeyboard: buildPreviewKeyboard(token, drafts),
      });
      return;
    }

    if (action === 'sc') {
      if (draft.type === 'TRANSFER') {
        await tg.answerCallbackQuery(cb.id, 'Giao dịch chuyển ví không có danh mục.');
        return;
      }
      const categories = await listCategories(env.DB, { type: draft.type });
      const chosen = categories[idx];
      if (!chosen) {
        await tg.answerCallbackQuery(cb.id, 'Không tìm thấy danh mục.');
        return;
      }
      draft.categoryId = chosen.id;
      draft.categoryName = chosen.name;
      if (!await updatePendingAction(env.DB, token, chatId, {
        ...pending.payload,
        previewMessageId: messageId,
      })) {
        await tg.answerCallbackQuery(cb.id, await draftStatus(env.DB, token, chatId));
        return;
      }
      await tg.answerCallbackQuery(cb.id, `Đã đổi danh mục: ${chosen.name}`);
      await tg.editMessageText(chatId, messageId, formatBatchDraftPreview(drafts), {
        inlineKeyboard: buildPreviewKeyboard(token, drafts),
      });
      return;
    }
  }

  if (action === 'confirm') {
    const pending = await getPendingAction<
      PendingBatchTransactions | ParsedTransactionDraft
    >(env.DB, token, chatId);

    if (!pending) {
      await tg.answerCallbackQuery(cb.id, await draftStatus(env.DB, token, chatId));
      return;
    }

    const drafts: ParsedTransactionDraft[] =
      'drafts' in pending.payload ? pending.payload.drafts : [pending.payload];

    let committed = false;
    try {
      const tz = await getTimezone(env.DB);
      const today = todayInTimezone(tz);
      const saved = await createTransactionsBatch(
        env.DB,
        drafts.map((d) => ({
          id: d.requestId,
          date: d.date,
          type: d.type,
          amount: d.amount,
          walletId: d.walletId,
          toWalletId: d.toWalletId || undefined,
          categoryId: d.categoryId || undefined,
          note: d.note,
        })),
        today,
        pendingConfirmation(env.DB, token, chatId, pending.payload),
      );
      committed = true;

      const wallets = await listWalletsWithBalances(env.DB);
      const touchedWalletIds = new Set<string>();
      for (const tx of saved) {
        touchedWalletIds.add(tx.walletId);
        if (tx.toWalletId) touchedWalletIds.add(tx.toWalletId);
      }

      const balanceLines = wallets
        .filter((w) => touchedWalletIds.has(w.id))
        .map((w) => {
          const negMark = w.balance < 0 ? ' (số dư âm)' : '';
          return `Số dư ${w.name}: ${formatVnd(w.balance)}${negMark}`;
        });

      // Check budget alerts for any EXPENSE months/categories touched
      const expenseMonths = new Map<string, Set<string>>();
      for (const tx of saved) {
        if (tx.type === 'EXPENSE') {
          const month = tx.date.slice(0, 7);
          const set = expenseMonths.get(month) ?? new Set<string>();
          if (tx.categoryId) set.add(tx.categoryId);
          expenseMonths.set(month, set);
        }
      }

      const budgetWarnings: string[] = [];
      const budgets = await listBudgetsForMonths(env.DB, [...expenseMonths.keys()]);
      for (const b of budgets) {
        const month = b.month;
        const categoryIds = expenseMonths.get(month)!;
        const relevant = !b.categoryId || categoryIds.has(b.categoryId);
        if (relevant && warnBudget(b)) budgetWarnings.push(budgetText(b, true));
      }

      const MAX_SAVED_LINES = 15;
      const savedLines = [
        saved.length === 1 ? 'Đã lưu giao dịch' : `Đã lưu ${saved.length} giao dịch`,
        '',
        transactionList(saved.slice(0, MAX_SAVED_LINES).map((tx, i) => ({ ...drafts[i]!, ...tx }))),
        ...(saved.length > MAX_SAVED_LINES
          ? [`Còn ${saved.length - MAX_SAVED_LINES} giao dịch khác. Xem bằng /recent.`] : []),
      ];
      const fullMessage = [
        ...savedLines,
        ...(balanceLines.length > 0 ? ['', ...balanceLines] : []),
        ...(budgetWarnings.length > 0 ? ['', ...budgetWarnings] : []),
      ].join('\n');

      await tg.answerCallbackQuery(cb.id, `Đã lưu ${saved.length} giao dịch.`);
      await tg.editMessageText(chatId, messageId, fullMessage);
    } catch (err) {
      if (committed) {
        console.error(JSON.stringify({ event: 'confirmation_response_failed' }));
        await tg.sendMessage(chatId, 'Đã lưu giao dịch. Xem chi tiết bằng /recent.');
        return;
      }
      if (err instanceof AppError && (err.code === 'DUPLICATE_REQUEST' || err.code === 'CONFLICT')) {
        await tg.answerCallbackQuery(cb.id, await draftStatus(env.DB, token, chatId));
        return;
      }
      // Keep the preview and buttons intact for a fresh callback after a storage failure.
      const msg = err instanceof AppError ? err.message : 'Không thể lưu. Vui lòng thử lại.';
      await tg.answerCallbackQuery(cb.id, msg);
    }
    return;
  }

  await tg.answerCallbackQuery(cb.id);
}

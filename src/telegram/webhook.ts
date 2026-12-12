import {
  applyDraftEdit,
  bytesToDataUrl,
  parseTransactionImage,
  parseTransactionMessages,
  transcribeVietnameseAudio,
} from '../ai/parser';
import { splitClauses, transactionDate, moneyInClause } from '../ai/vietnamese';
import { listBudgetsForMonths } from '../db/budgets';
import { listCategories } from '../db/categories';
import { settleDebt } from '../db/debts';
import {
  createPendingAction,
  deletePendingAction,
  findPendingActionByMessageId,
  getPendingAction,
  pendingConfirmation,
  pruneExpiredPendingActions,
  tryMarkUpdateProcessed,
  updatePendingAction,
} from '../db/pending';
import { getTimezone } from '../db/settings';
import { findQuickTemplateById } from '../db/templates';
import { createTransactionsBatch } from '../db/transactions';
import { listWallets, listWalletsWithBalances } from '../db/wallets';
import { AppError } from '../errors';
import type {
  AppEnv,
  ParsedTransactionDraft,
  PendingBatchTransactions,
} from '../types';
import { newId } from '../utils/crypto';
import { parseTransactionsCsv } from '../utils/csv';
import { formatDisplayDate, formatDisplayMonth, todayInTimezone } from '../utils/datetime';
import { escapeHtml, formatVnd } from '../utils/format';
import { type InlineKeyboardButton, TelegramClient } from './client';
import { handleSlashCommand } from './commands';

export interface TelegramPhotoSize {
  file_id: string;
  width: number;
  height: number;
  file_size?: number;
}

export interface TelegramDocument {
  file_id: string;
  mime_type?: string;
  file_name?: string;
  file_size?: number;
}

export interface TelegramVoice {
  file_id: string;
  duration?: number;
  mime_type?: string;
  file_size?: number;
}

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number };
    chat: { id: number };
    text?: string;
    caption?: string;
    photo?: TelegramPhotoSize[];
    document?: TelegramDocument;
    voice?: TelegramVoice;
    audio?: TelegramVoice;
    reply_to_message?: {
      message_id: number;
    };
  };
  callback_query?: {
    id: string;
    from: { id: number };
    message?: {
      message_id: number;
      chat: { id: number };
    };
    data?: string;
  };
}

const MAX_PHOTO_DIMENSION = 1280;
const MAX_PHOTO_BYTES = 2_500_000;
const MAX_IMAGE_DOCUMENT_BYTES = 4 * 1024 * 1024;
const MAX_VOICE_BYTES = 4 * 1024 * 1024;
const MAX_VOICE_DURATION_SEC = 120;
const MAX_CSV_DOCUMENT_BYTES = 1024 * 1024;

/**
 * Selects the sharpest Telegram photo variant within safe dimension/size bounds
 * to keep OCR accurate while staying within Workers Free CPU and Neuron budgets.
 */
export function pickBestPhotoFileId(photos: TelegramPhotoSize[]): string | null {
  if (photos.length === 0) return null;

  const withinBounds = photos.filter(
    (p) =>
      Math.max(p.width, p.height) <= MAX_PHOTO_DIMENSION &&
      (p.file_size === undefined || p.file_size <= MAX_PHOTO_BYTES),
  );

  if (withinBounds.length > 0) {
    withinBounds.sort((a, b) => b.width * b.height - a.width * a.height);
    return withinBounds[0]?.file_id ?? null;
  }

  const sortedBySize = [...photos].sort(
    (a, b) => (a.file_size ?? a.width * a.height) - (b.file_size ?? b.width * b.height),
  );
  return sortedBySize[0]?.file_id ?? null;
}

function formatSingleDraftPreview(draft: ParsedTransactionDraft): string {
  const typeLabel =
    draft.type === 'INCOME'
      ? 'THU NHẬP'
      : draft.type === 'TRANSFER'
        ? 'CHUYỂN VÍ'
        : 'CHI TIÊU';

  const lines = [
    `<b>Xác nhận giao dịch (${typeLabel}):</b>`,
    '',
    `• Số tiền: <b>${formatVnd(draft.amount)}</b>`,
    `• Ngày: <code>${formatDisplayDate(draft.date)}</code>`,
  ];

  if (draft.type === 'TRANSFER') {
    lines.push(`• Từ ví: <b>${escapeHtml(draft.walletName)}</b>`);
    lines.push(`• Sang ví: <b>${escapeHtml(draft.toWalletName)}</b>`);
  } else {
    lines.push(`• Ví: <b>${escapeHtml(draft.walletName)}</b>`);
    lines.push(`• Danh mục: <b>${escapeHtml(draft.categoryName)}</b>`);
  }

  if (draft.note) {
    lines.push(`• Ghi chú: ${escapeHtml(draft.note)}`);
  }

  lines.push('');
  lines.push('<i>Mẹo: Reply tin nhắn này để sửa nhanh (VD: "55k", "hôm qua", "ghi chú ăn trưa").</i>');

  return lines.join('\n');
}

function formatBatchDraftPreview(drafts: ParsedTransactionDraft[]): string {
  if (drafts.length === 1 && drafts[0]) {
    return formatSingleDraftPreview(drafts[0]);
  }

  const totalAmount = drafts.reduce((sum, d) => sum + d.amount, 0);
  const lines = [
    `<b>Xác nhận ${drafts.length} giao dịch:</b>`,
    '',
    ...drafts.map((d, idx) => {
      const sign = d.type === 'INCOME' ? '+' : d.type === 'EXPENSE' ? '-' : '⇄';
      const detail =
        d.type === 'TRANSFER'
          ? `${escapeHtml(d.walletName)} → ${escapeHtml(d.toWalletName)}`
          : `${escapeHtml(d.categoryName)} (${escapeHtml(d.walletName)})`;
      const notePart = d.note ? ` — ${escapeHtml(d.note)}` : '';
      return `${idx + 1}. ${formatDisplayDate(d.date)} | <b>${sign}${formatVnd(d.amount)}</b> | ${detail}${notePart}`;
    }),
    '',
    `Tổng giá trị: <b>${formatVnd(totalAmount)}</b>`,
    '',
    '<i>Mẹo: Reply tin nhắn này để sửa nhanh (VD: "dòng 1 đổi thành 55k", "đổi tất cả sang ví VCB").</i>',
  ];

  return lines.join('\n');
}

export function buildPreviewKeyboard(
  token: string,
  drafts: ParsedTransactionDraft[],
): InlineKeyboardButton[][] {
  const saveLabel =
    drafts.length > 1 ? `Lưu tất cả (${drafts.length})` : 'Lưu giao dịch';

  const rows: InlineKeyboardButton[][] = [
    [
      { text: saveLabel, callback_data: `confirm:${token}` },
      { text: 'Hủy', callback_data: `cancel:${token}` },
    ],
  ];

  if (drafts.length === 1 && drafts[0]) {
    if (drafts[0].type === 'TRANSFER') {
      rows.push([
        { text: 'Đổi ví nguồn', callback_data: `ew:${token}` },
        { text: 'Đổi ví đích', callback_data: `etw:${token}` },
      ]);
    } else {
      rows.push([
        { text: 'Đổi ví', callback_data: `ew:${token}` },
        { text: 'Đổi danh mục', callback_data: `ec:${token}` },
      ]);
    }
  }

  return rows;
}

function chunkButtons(buttons: InlineKeyboardButton[], perRow = 2): InlineKeyboardButton[][] {
  const rows: InlineKeyboardButton[][] = [];
  for (let i = 0; i < buttons.length; i += perRow) {
    rows.push(buttons.slice(i, i + perRow));
  }
  return rows;
}

export class UpdateRegistrationError extends Error {}

function clarification(text: string, today: string): string {
  for (const clause of splitClauses(text)) {
    if (transactionDate(clause, today) === null) {
      return 'Chưa xác định được ngày hợp lệ. Vui lòng gửi lại với ngày cụ thể (DD/MM/YYYY), không sau hôm nay.';
    }
    const { price, ambiguous } = moneyInClause(clause);
    if (!price || ambiguous) {
      return `Chưa rõ số tiền cho “${escapeHtml(clause.slice(0, 100))}”. Chưa lưu khoản nào. Vui lòng gửi lại đầy đủ, ví dụ: <code>phở 45k, cà phê 25k</code>.`;
    }
  }
  return 'Chưa thể xác nhận đủ các khoản. Vui lòng tách thành từng tin nhắn, ví dụ: <code>ăn phở 45k</code>.';
}

export async function handleTelegramUpdate(
  env: AppEnv,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  update: TelegramUpdate,
): Promise<void> {
  const allowedUserId = (
    env.TELEGRAM_ALLOWED_USER_ID ||
    env.TELEGRAM_CHAT_ID ||
    ''
  ).trim();
  if (!allowedUserId) {
    console.error(JSON.stringify({ event: 'missing_allowed_user_id' }));
    return;
  }

  const sender = update.callback_query?.from ?? update.message?.from;
  const chat = (update.callback_query ? update.callback_query.message : update.message)?.chat;
  const allowedChatId = env.TELEGRAM_CHAT_ID?.trim() || allowedUserId;
  if (!sender || !chat || String(sender.id) !== allowedUserId || String(chat.id) !== allowedChatId) {
    return;
  }

  // Deduplicate repeated Telegram webhook deliveries across Workers isolates
  if (!Number.isSafeInteger(update.update_id)) return;
  const isNewUpdate = await tryMarkUpdateProcessed(env.DB, update.update_id).catch(() => {
    throw new UpdateRegistrationError();
  });
  if (!isNewUpdate) {
    return;
  }

  const tg = new TelegramClient(env.TELEGRAM_BOT_TOKEN);

  try {
    await processRegisteredUpdate(env, ctx, update, tg);
  } catch {
    // The update is already claimed. Replaying commands could repeat a committed write.
    console.error(JSON.stringify({ event: 'registered_update_failed' }));
    await tg.sendMessage(allowedChatId,
      'Không thể hoàn tất yêu cầu. Vui lòng kiểm tra sổ trước khi thử lại để tránh ghi trùng.');
  }
}

async function processRegisteredUpdate(
  env: AppEnv,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  update: TelegramUpdate,
  tg: TelegramClient,
): Promise<void> {
  // 1. Handle inline button callbacks (Confirm / Cancel)
  if (update.callback_query) {
    const cb = update.callback_query;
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

    if (action === 'cancel') {
      await deletePendingAction(env.DB, token, chatId);
      await tg.answerCallbackQuery(cb.id, 'Đã hủy.');
      await tg.editMessageText(chatId, messageId, 'Đã hủy giao dịch.');
      return;
    }

    if (action === 'ds') {
      try {
        const tz = await getTimezone(env.DB);
        const today = todayInTimezone(tz);
        const { debt, transaction } = await settleDebt(env.DB, token, today);
        await tg.answerCallbackQuery(cb.id, `Đã tất toán với ${debt.person}!`);
        await tg.sendMessage(
          chatId,
          `<b>Đã tất toán khoản ${debt.direction === 'LENT' ? 'cho vay' : 'đi vay'} với ${escapeHtml(debt.person)}</b>\n` +
            `• Đã tự ghi giao dịch ${transaction.type} <b>${formatVnd(transaction.amount)}</b> (<code>${transaction.id.slice(0, 8)}</code>) vào ví <b>${escapeHtml(debt.walletName)}</b>.`,
        );
      } catch (err) {
        const msg = err instanceof AppError ? err.message : 'Không thể tất toán khoản này.';
        await tg.answerCallbackQuery(cb.id, msg);
      }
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
        await tg.answerCallbackQuery(cb.id, 'Yêu cầu đã hết hạn hoặc đã xử lý.');
        await tg.editMessageText(
          chatId,
          messageId,
          'Yêu cầu xác nhận đã hết hạn hoặc đã được xử lý trước đó.',
        );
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
            text: isCurrent ? `✓ ${w.name}` : w.name,
            callback_data: `${selectAction}:${token}:${idx}`,
          };
        });
        const label = action === 'etw' ? 'Chọn ví đích mới:' : 'Chọn ví mới:';
        await tg.answerCallbackQuery(cb.id);
        await tg.editMessageText(chatId, messageId, `<b>${label}</b>`, {
          inlineKeyboard: [
            ...chunkButtons(buttons, 2),
            [{ text: '← Quay lại', callback_data: `bk:${token}` }],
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
          text: cat.id === draft.categoryId ? `✓ ${cat.name}` : cat.name,
          callback_data: `sc:${token}:${idx}`,
        }));
        await tg.answerCallbackQuery(cb.id);
        await tg.editMessageText(chatId, messageId, '<b>Chọn danh mục mới:</b>', {
          inlineKeyboard: [
            ...chunkButtons(buttons, 2),
            [{ text: '← Quay lại', callback_data: `bk:${token}` }],
          ],
        });
        return;
      }
    }

    if (action === 'sw' || action === 'stw' || action === 'sc') {
      const pending = await getPendingAction<PendingBatchTransactions>(env.DB, token, chatId);
      const draft = pending?.payload.drafts[0];
      if (!pending || !draft) {
        await tg.answerCallbackQuery(cb.id, 'Yêu cầu đã hết hạn hoặc đã xử lý.');
        await tg.editMessageText(
          chatId,
          messageId,
          'Yêu cầu xác nhận đã hết hạn hoặc đã được xử lý trước đó.',
        );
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
        await updatePendingAction(env.DB, token, chatId, {
          ...pending.payload,
          previewMessageId: messageId,
        });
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
        await updatePendingAction(env.DB, token, chatId, {
          ...pending.payload,
          previewMessageId: messageId,
        });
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
        await tg.answerCallbackQuery(cb.id, 'Yêu cầu đã hết hạn hoặc đã xử lý.');
        await tg.editMessageText(
          chatId,
          messageId,
          'Yêu cầu xác nhận đã hết hạn hoặc đã được xử lý trước đó.',
        );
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
            const negMark = w.balance < 0 ? ' (Âm)' : '';
            return `• Số dư <b>${escapeHtml(w.name)}</b>: <code>${formatVnd(w.balance)}</code>${negMark}`;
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
          if (relevant && (b.status === 'REACHED' || b.status === 'EXCEEDED')) {
            const label =
              b.status === 'EXCEEDED' ? 'VƯỢT HẠN MỨC' : 'ĐẠT HẠN MỨC';
            budgetWarnings.push(
              `• Cảnh báo ngân sách <b>${escapeHtml(b.categoryName)}</b> (${formatDisplayMonth(month)}): ${label} (${b.percentUsed}% — ${formatVnd(b.spent)}/${formatVnd(b.amount)})`,
            );
          }
        }

        const MAX_SAVED_LINES = 15;
        const savedLines =
          saved.length === 1 && saved[0] && drafts[0]
            ? [
                `<b>Đã lưu giao dịch</b> (<code>${saved[0].id.slice(0, 8)}</code>)`,
                `• ${formatDisplayDate(saved[0].date)} | <b>${formatVnd(saved[0].amount)}</b> (${saved[0].type})`,
                saved[0].type === 'TRANSFER'
                  ? `• ${escapeHtml(drafts[0].walletName)} → ${escapeHtml(drafts[0].toWalletName)}`
                  : `• ${escapeHtml(drafts[0].categoryName)} — ${escapeHtml(drafts[0].walletName)}`,
                ...(saved[0].note ? [`• Ghi chú: ${escapeHtml(saved[0].note)}`] : []),
              ]
            : [
                `<b>Đã lưu ${saved.length} giao dịch:</b>`,
                ...saved.slice(0, MAX_SAVED_LINES).map((tx, idx) => {
                  const d = drafts[idx];
                  const sign = tx.type === 'INCOME' ? '+' : tx.type === 'EXPENSE' ? '-' : '⇄';
                  const label =
                    tx.type === 'TRANSFER'
                      ? `${escapeHtml(d?.walletName ?? '')} → ${escapeHtml(d?.toWalletName ?? '')}`
                      : `${escapeHtml(d?.categoryName ?? '')} (${escapeHtml(d?.walletName ?? '')})`;
                  return `• <code>${tx.id.slice(0, 8)}</code> | ${formatDisplayDate(tx.date)} | <b>${sign}${formatVnd(tx.amount)}</b> | ${label}`;
                }),
                ...(saved.length > MAX_SAVED_LINES
                  ? [`<i>... và ${saved.length - MAX_SAVED_LINES} giao dịch khác.</i>`]
                  : []),
              ];

        const fullMessage = [
          ...savedLines,
          ...(balanceLines.length > 0 ? ['', ...balanceLines] : []),
          ...(budgetWarnings.length > 0 ? ['', ...budgetWarnings] : []),
        ].join('\n');

        await tg.answerCallbackQuery(cb.id, `Đã lưu ${saved.length} giao dịch!`);
        await tg.editMessageText(chatId, messageId, fullMessage);
      } catch (err) {
        if (committed) {
          console.error(JSON.stringify({ event: 'confirmation_response_failed' }));
          await tg.sendMessage(chatId, 'Đã ghi sổ. Không tải được chi tiết xác nhận. Bạn có thể kiểm tra bằng /day.');
          return;
        }
        if (err instanceof AppError && err.code === 'DUPLICATE_REQUEST') {
          await tg.answerCallbackQuery(cb.id, 'Giao dịch đã được ghi trước đó.');
          await tg.editMessageText(
            chatId,
            messageId,
            'Giao dịch này đã được ghi nhận trước đó (chống trùng lặp).',
          );
          return;
        }
        // Keep the preview and buttons intact for a fresh callback after a storage failure.
        const msg = err instanceof AppError ? err.message : 'Không thể lưu. Vui lòng thử lại.';
        await tg.answerCallbackQuery(cb.id, msg);
      }
      return;
    }

    await tg.answerCallbackQuery(cb.id);
    return;
  }

  // 2. Handle incoming messages (text, photo, or image document)
  const message = update.message;
  if (!message) {
    return;
  }

  const hasPhoto = Array.isArray(message.photo) && message.photo.length > 0;
  const hasImageDocument = Boolean(message.document?.mime_type?.startsWith('image/'));
  const voiceMedia = message.voice ?? message.audio;
  const hasVoice = Boolean(voiceMedia?.file_id);
  const hasCsvDocument = Boolean(
    message.document &&
      (message.document.mime_type === 'text/csv' ||
        message.document.file_name?.toLowerCase().endsWith('.csv')),
  );
  const hasText = Boolean(message.text);

  if (!hasText && !hasPhoto && !hasImageDocument && !hasCsvDocument && !hasVoice) {
    return;
  }

  const chatId = String(message.chat.id);

  // 2a-voice. Handle Telegram voice note / audio message via Workers AI Whisper
  if (hasVoice && voiceMedia) {
    if (voiceMedia.file_size && voiceMedia.file_size > MAX_VOICE_BYTES) {
      await tg.sendMessage(chatId, 'Tin nhắn thoại quá lớn (tối đa 4MB).');
      return;
    }
    if (voiceMedia.duration && voiceMedia.duration > MAX_VOICE_DURATION_SEC) {
      await tg.sendMessage(chatId, 'Tin nhắn thoại quá dài (tối đa 2 phút).');
      return;
    }

    const [wallets, categories, tz] = await Promise.all([
      listWallets(env.DB),
      listCategories(env.DB),
      getTimezone(env.DB),
    ]);

    if (wallets.length === 0) {
      await tg.sendMessage(
        chatId,
        'Bạn cần tạo ít nhất một ví trước khi ghi giao dịch.\nVí dụ: <code>/wallet Tiền mặt | CASH | 500k</code>',
      );
      return;
    }

    const today = todayInTimezone(tz);
    const statusMsgId = await tg.sendMessage(chatId, 'Đang nghe tin nhắn thoại...');

    const replyVoiceResult = async (
      body: string,
      inlineKeyboard?: InlineKeyboardButton[][],
    ): Promise<void> => {
      if (statusMsgId !== null) {
        await tg.editMessageText(chatId, statusMsgId, body, { inlineKeyboard });
      } else {
        await tg.sendMessage(chatId, body, { inlineKeyboard });
      }
    };

    ctx.waitUntil(
      (async () => {
        try {
          const downloaded = await tg.downloadFile(voiceMedia.file_id, MAX_VOICE_BYTES);
          if (!downloaded) {
            await replyVoiceResult('Không thể tải tin nhắn thoại từ Telegram. Vui lòng thử lại.');
            return;
          }

          const transcript = await transcribeVietnameseAudio(env.AI, downloaded.bytes);
          if (!transcript) {
            await replyVoiceResult('Chưa nghe rõ nội dung trong tin nhắn thoại. Vui lòng thử lại hoặc nhập bằng chữ, ví dụ: phở 45k.');
            return;
          }

          const drafts = await parseTransactionMessages(
            env.AI,
            transcript,
            wallets,
            categories,
            today,
          );
          if (drafts.length === 0) {
            await replyVoiceResult(
              `<i>Nghe được: "${escapeHtml(transcript)}"</i>\n\n${clarification(transcript, today)}`,
            );
            return;
          }

          const pendingPayload: PendingBatchTransactions = {
            drafts: drafts.map((d) => ({ ...d, requestId: newId() })),
            previewMessageId: statusMsgId ?? undefined,
          };

          const token = await createPendingAction(
            env.DB,
            chatId,
            'CREATE_TRANSACTION',
            pendingPayload,
          );
          await pruneExpiredPendingActions(env.DB);

          const previewText = `<i>Nghe được: "${escapeHtml(transcript)}"</i>\n\n${formatBatchDraftPreview(drafts)}`;
          const keyboard = buildPreviewKeyboard(token, drafts);

          if (statusMsgId !== null) {
            await tg.editMessageText(chatId, statusMsgId, previewText, {
              inlineKeyboard: keyboard,
            });
          } else {
            const sentMsgId = await tg.sendMessage(chatId, previewText, {
              inlineKeyboard: keyboard,
            });
            if (sentMsgId !== null) {
              await updatePendingAction(env.DB, token, chatId, {
                ...pendingPayload,
                previewMessageId: sentMsgId,
              });
            }
          }
        } catch (err) {
          console.error(
            JSON.stringify({
              event: 'telegram_voice_error',
              error: err instanceof Error ? err.name : 'UnknownError',
            }),
          );
          await replyVoiceResult('Đã xảy ra lỗi khi xử lý tin nhắn thoại. Vui lòng thử lại sau.');
        }
      })(),
    );
    return;
  }

  // 2a-csv. Handle CSV import file upload
  if (hasCsvDocument && message.document) {
    if (message.document.file_size && message.document.file_size > MAX_CSV_DOCUMENT_BYTES) {
      await tg.sendMessage(chatId, 'Tệp CSV quá lớn (tối đa 1MB). Vui lòng tách nhỏ tệp.');
      return;
    }

    const [wallets, categories, tz] = await Promise.all([
      listWallets(env.DB),
      listCategories(env.DB),
      getTimezone(env.DB),
    ]);

    if (wallets.length === 0) {
      await tg.sendMessage(
        chatId,
        'Bạn cần tạo ít nhất một ví trước khi nhập CSV.\nVí dụ: <code>/wallet Tiền mặt | CASH | 500k</code>',
      );
      return;
    }

    const downloaded = await tg.downloadFile(message.document.file_id, MAX_CSV_DOCUMENT_BYTES);
    if (!downloaded) {
      await tg.sendMessage(chatId, 'Không thể tải tệp CSV từ Telegram. Vui lòng thử gửi lại.');
      return;
    }

    const csvText = new TextDecoder('utf-8').decode(downloaded.bytes);
    const today = todayInTimezone(tz);
    const parsed = parseTransactionsCsv(csvText, wallets, categories, today);

    if (parsed.drafts.length === 0) {
      const errLines = parsed.errors.slice(0, 6).map((e) => `• ${escapeHtml(e)}`);
      await tg.sendMessage(
        chatId,
        ['<b>Không thể nhập tệp CSV:</b>', '', ...errLines].join('\n'),
      );
      return;
    }

    const pendingPayload: PendingBatchTransactions = { drafts: parsed.drafts };
    const token = await createPendingAction(env.DB, chatId, 'CREATE_TRANSACTION', pendingPayload);
    ctx.waitUntil(pruneExpiredPendingActions(env.DB));

    const totalAmount = parsed.drafts.reduce((sum, d) => sum + d.amount, 0);
    const previewLines = [
      `<b>Xác nhận nhập CSV (${parsed.drafts.length}/${parsed.totalRows} dòng hợp lệ):</b>`,
      '',
      `• Tổng giá trị: <b>${formatVnd(totalAmount)}</b>`,
      ...parsed.drafts.slice(0, 5).map((d, idx) => {
        const sign = d.type === 'INCOME' ? '+' : d.type === 'EXPENSE' ? '-' : '⇄';
        return `${idx + 1}. ${formatDisplayDate(d.date)} | <b>${sign}${formatVnd(d.amount)}</b> | ${escapeHtml(d.walletName)}${d.note ? ` — ${escapeHtml(d.note)}` : ''}`;
      }),
      ...(parsed.drafts.length > 5
        ? [`<i>... và ${parsed.drafts.length - 5} giao dịch khác.</i>`]
        : []),
    ];

    if (parsed.errors.length > 0) {
      previewLines.push(
        '',
        `<b>Bỏ qua ${parsed.errors.length} dòng lỗi:</b>`,
        ...parsed.errors.slice(0, 5).map((e) => `• ${escapeHtml(e)}`),
      );
    }

    await tg.sendMessage(chatId, previewLines.join('\n'), {
      inlineKeyboard: [
        [
          { text: `Nhập ${parsed.drafts.length} giao dịch`, callback_data: `confirm:${token}` },
          { text: 'Hủy', callback_data: `cancel:${token}` },
        ],
      ],
    });
    return;
  }

  // 2a. Handle receipt / bank transfer screenshot (photo or image document)
  if (hasPhoto || hasImageDocument) {
    if (
      !hasPhoto &&
      message.document?.file_size &&
      message.document.file_size > MAX_IMAGE_DOCUMENT_BYTES
    ) {
      await tg.sendMessage(
        chatId,
        'Ảnh quá lớn (tối đa 4MB). Vui lòng gửi ảnh trực tiếp (chế độ nén mặc định) trên Telegram.',
      );
      return;
    }

    const fileId = hasPhoto
      ? pickBestPhotoFileId(message.photo!)
      : (message.document?.file_id ?? null);

    if (!fileId) {
      await tg.sendMessage(chatId, 'Không tìm thấy tệp ảnh hợp lệ để đọc.');
      return;
    }

    const [wallets, categories, tz] = await Promise.all([
      listWallets(env.DB),
      listCategories(env.DB),
      getTimezone(env.DB),
    ]);

    if (wallets.length === 0) {
      await tg.sendMessage(
        chatId,
        'Bạn cần tạo ít nhất một ví trước khi ghi giao dịch.\nVí dụ: <code>/wallet Tiền mặt | CASH | 500k</code>',
      );
      return;
    }

    const caption = message.caption ?? '';
    const today = todayInTimezone(tz);
    const statusMsgId = await tg.sendMessage(chatId, 'Đang đọc thông tin từ ảnh hóa đơn...');

    const replyResult = async (
      body: string,
      inlineKeyboard?: Array<Array<{ text: string; callback_data: string }>>,
    ): Promise<void> => {
      if (statusMsgId !== null) {
        await tg.editMessageText(chatId, statusMsgId, body, { inlineKeyboard });
      } else {
        await tg.sendMessage(chatId, body, { inlineKeyboard });
      }
    };

    // Offload image download + Vision inference so Telegram receives 200 OK immediately
    ctx.waitUntil(
      (async () => {
        try {
          const downloaded = await tg.downloadFile(fileId, MAX_IMAGE_DOCUMENT_BYTES);
          if (!downloaded) {
            await replyResult(
              'Không thể tải ảnh từ Telegram hoặc ảnh vượt quá giới hạn 4MB. Vui lòng thử gửi lại.',
            );
            return;
          }

          const imageDataUrl = bytesToDataUrl(downloaded.bytes, downloaded.mimeType);
          const drafts = await parseTransactionImage(
            env.AI,
            imageDataUrl,
            caption,
            wallets,
            categories,
            today,
          );

          if (drafts.length === 0) {
            await replyResult(
              'Chưa nhận diện được giao dịch tài chính từ ảnh này. Bạn có thể chụp rõ hơn phần tổng tiền hoặc gửi kèm chú thích (ví dụ: <code>ăn trưa 50k</code>).',
            );
            return;
          }

          const pendingPayload: PendingBatchTransactions = {
            drafts: drafts.map((d) => ({ ...d, requestId: newId() })),
            previewMessageId: statusMsgId ?? undefined,
          };

          const token = await createPendingAction(
            env.DB,
            chatId,
            'CREATE_TRANSACTION',
            pendingPayload,
          );
          await pruneExpiredPendingActions(env.DB);

          const keyboard = buildPreviewKeyboard(token, drafts);
          if (statusMsgId !== null) {
            await tg.editMessageText(chatId, statusMsgId, formatBatchDraftPreview(drafts), {
              inlineKeyboard: keyboard,
            });
          } else {
            const sentMsgId = await tg.sendMessage(chatId, formatBatchDraftPreview(drafts), {
              inlineKeyboard: keyboard,
            });
            if (sentMsgId !== null) {
              await updatePendingAction(env.DB, token, chatId, {
                ...pendingPayload,
                previewMessageId: sentMsgId,
              });
            }
          }
        } catch (err) {
          console.error(
            JSON.stringify({
              event: 'telegram_photo_ocr_error',
              error: err instanceof Error ? err.name : 'UnknownError',
            }),
          );
          await replyResult('Đã xảy ra lỗi khi đọc ảnh hóa đơn. Vui lòng thử lại sau.');
        }
      })(),
    );
    return;
  }

  // 2b. Handle incoming text messages
  const text = (message.text ?? '').trim();
  if (text.startsWith('/')) {
    await handleSlashCommand(env.DB, env.AI, tg, chatId, text);
    return;
  }

  const [wallets, categories, tz] = await Promise.all([
    listWallets(env.DB),
    listCategories(env.DB),
    getTimezone(env.DB),
  ]);

  if (wallets.length === 0) {
    await tg.sendMessage(
      chatId,
      'Bạn cần tạo ít nhất một ví trước khi ghi giao dịch.\nVí dụ: <code>/wallet Tiền mặt | CASH | 500k</code>',
    );
    return;
  }

  const today = todayInTimezone(tz);

  // 2c. If user replied to an active preview message, apply their edit instruction to that draft
  const repliedToId = message.reply_to_message?.message_id;
  if (repliedToId) {
    const pending = await findPendingActionByMessageId<PendingBatchTransactions>(
      env.DB,
      chatId,
      repliedToId,
    );
    if (pending && pending.payload.drafts.length > 0) {
      const editedDrafts = await applyDraftEdit(
        env.AI,
        pending.payload.drafts,
        text,
        wallets,
        categories,
        today,
      );

      if (editedDrafts.length === 0) {
        await tg.sendMessage(
          chatId,
          'Chưa hiểu yêu cầu chỉnh sửa. Bạn có thể nhắn ngắn gọn như: <code>55k</code>, <code>hôm qua</code>, <code>ví VCB</code>, hoặc <code>ghi chú ăn trưa</code>.',
        );
        return;
      }

      const nextPayload: PendingBatchTransactions = {
        drafts: editedDrafts.map((d, idx) => ({
          ...d,
          requestId: pending.payload.drafts[idx]?.requestId ?? newId(),
        })),
        previewMessageId: repliedToId,
      };

      await updatePendingAction(env.DB, pending.id, chatId, nextPayload);
      await tg.editMessageText(chatId, repliedToId, formatBatchDraftPreview(nextPayload.drafts), {
        inlineKeyboard: buildPreviewKeyboard(pending.id, nextPayload.drafts),
      });
      await tg.sendMessage(chatId, 'Đã cập nhật bản nháp giao dịch ở trên.');
      return;
    }
  }

  const drafts = await parseTransactionMessages(env.AI, text, wallets, categories, today);
  if (drafts.length === 0) {
    await tg.sendMessage(
      chatId,
      clarification(text, today),
    );
    return;
  }

  const pendingPayload: PendingBatchTransactions = {
    drafts: drafts.map((d) => ({ ...d, requestId: newId() })),
  };

  const token = await createPendingAction(env.DB, chatId, 'CREATE_TRANSACTION', pendingPayload);
  ctx.waitUntil(pruneExpiredPendingActions(env.DB));

  const preview = formatBatchDraftPreview(drafts);
  if (preview.length > 4000) {
    await deletePendingAction(env.DB, token, chatId);
    await tg.sendMessage(chatId, 'Bản xem trước quá dài. Vui lòng chia thành các tin nhắn ngắn hơn.');
    return;
  }
  const previewMsgId = await tg.sendMessage(chatId, preview, {
    inlineKeyboard: buildPreviewKeyboard(token, drafts),
  });
  if (previewMsgId !== null) {
    await updatePendingAction(env.DB, token, chatId, {
      ...pendingPayload,
      previewMessageId: previewMsgId,
    });
  }
}

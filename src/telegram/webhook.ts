import { parseTransactionMessages } from '../ai/parser';
import { listBudgetsWithUsage } from '../db/budgets';
import { listCategories } from '../db/categories';
import {
  consumePendingAction,
  createPendingAction,
  deletePendingAction,
  pruneExpiredPendingActions,
  tryMarkUpdateProcessed,
} from '../db/pending';
import { getTimezone } from '../db/settings';
import { createTransactionsBatch } from '../db/transactions';
import { listWallets, listWalletsWithBalances } from '../db/wallets';
import { AppError } from '../errors';
import type {
  AppEnv,
  ParsedTransactionDraft,
  PendingBatchTransactions,
} from '../types';
import { newId } from '../utils/crypto';
import { todayInTimezone } from '../utils/datetime';
import { escapeHtml, formatVnd } from '../utils/format';
import { TelegramClient } from './client';
import { handleSlashCommand } from './commands';

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number };
    chat: { id: number };
    text?: string;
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
    `• Ngày: <code>${draft.date}</code>`,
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
      return `${idx + 1}. ${d.date} | <b>${sign}${formatVnd(d.amount)}</b> | ${detail}${notePart}`;
    }),
    '',
    `Tổng giá trị: <b>${formatVnd(totalAmount)}</b>`,
  ];

  return lines.join('\n');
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

  // Deduplicate repeated Telegram webhook deliveries across Workers isolates
  const isNewUpdate = await tryMarkUpdateProcessed(env.DB, update.update_id);
  if (!isNewUpdate) {
    return;
  }

  const tg = new TelegramClient(env.TELEGRAM_BOT_TOKEN);

  // 1. Handle inline button callbacks (Confirm / Cancel)
  if (update.callback_query) {
    const cb = update.callback_query;
    if (String(cb.from.id) !== allowedUserId) {
      await tg.answerCallbackQuery(cb.id, 'Bạn không có quyền sử dụng bot này.');
      return;
    }

    const chatId = cb.message ? String(cb.message.chat.id) : '';
    const messageId = cb.message?.message_id;
    const data = cb.data ?? '';

    if (!chatId || !messageId) {
      await tg.answerCallbackQuery(cb.id);
      return;
    }

    const [action, token] = data.split(':');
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

    if (action === 'confirm') {
      const pending = await consumePendingAction<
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
        );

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
        for (const [month, categoryIds] of expenseMonths) {
          const budgets = await listBudgetsWithUsage(env.DB, month);
          for (const b of budgets) {
            const relevant = !b.categoryId || categoryIds.has(b.categoryId);
            if (relevant && (b.status === 'REACHED' || b.status === 'EXCEEDED')) {
              const label =
                b.status === 'EXCEEDED' ? 'VƯỢT HẠN MỨC' : 'ĐẠT HẠN MỨC';
              budgetWarnings.push(
                `• Cảnh báo ngân sách <b>${escapeHtml(b.categoryName)}</b> (${month}): ${label} (${b.percentUsed}% — ${formatVnd(b.spent)}/${formatVnd(b.amount)})`,
              );
            }
          }
        }

        const savedLines =
          saved.length === 1 && saved[0] && drafts[0]
            ? [
                `<b>Đã lưu giao dịch</b> (<code>${saved[0].id.slice(0, 8)}</code>)`,
                `• ${saved[0].date} | <b>${formatVnd(saved[0].amount)}</b> (${saved[0].type})`,
                saved[0].type === 'TRANSFER'
                  ? `• ${escapeHtml(drafts[0].walletName)} → ${escapeHtml(drafts[0].toWalletName)}`
                  : `• ${escapeHtml(drafts[0].categoryName)} — ${escapeHtml(drafts[0].walletName)}`,
                ...(saved[0].note ? [`• Ghi chú: ${escapeHtml(saved[0].note)}`] : []),
              ]
            : [
                `<b>Đã lưu ${saved.length} giao dịch:</b>`,
                ...saved.map((tx, idx) => {
                  const d = drafts[idx];
                  const sign = tx.type === 'INCOME' ? '+' : tx.type === 'EXPENSE' ? '-' : '⇄';
                  const label =
                    tx.type === 'TRANSFER'
                      ? `${escapeHtml(d?.walletName ?? '')} → ${escapeHtml(d?.toWalletName ?? '')}`
                      : `${escapeHtml(d?.categoryName ?? '')} (${escapeHtml(d?.walletName ?? '')})`;
                  return `• <code>${tx.id.slice(0, 8)}</code> | ${tx.date} | <b>${sign}${formatVnd(tx.amount)}</b> | ${label}`;
                }),
              ];

        const fullMessage = [
          ...savedLines,
          ...(balanceLines.length > 0 ? ['', ...balanceLines] : []),
          ...(budgetWarnings.length > 0 ? ['', ...budgetWarnings] : []),
        ].join('\n');

        await tg.answerCallbackQuery(cb.id, `Đã lưu ${saved.length} giao dịch!`);
        await tg.editMessageText(chatId, messageId, fullMessage);
      } catch (err) {
        if (err instanceof AppError && err.code === 'DUPLICATE_REQUEST') {
          await tg.answerCallbackQuery(cb.id, 'Giao dịch đã được ghi trước đó.');
          await tg.editMessageText(
            chatId,
            messageId,
            'Giao dịch này đã được ghi nhận trước đó (chống trùng lặp).',
          );
          return;
        }
        const msg = err instanceof AppError ? err.message : 'Không thể lưu giao dịch.';
        await tg.answerCallbackQuery(cb.id, 'Lưu thất bại.');
        await tg.editMessageText(chatId, messageId, `<b>Lỗi lưu giao dịch:</b> ${escapeHtml(msg)}`);
      }
      return;
    }

    await tg.answerCallbackQuery(cb.id);
    return;
  }

  // 2. Handle incoming text messages
  const message = update.message;
  if (!message || !message.text) {
    return;
  }

  const senderId = message.from ? String(message.from.id) : '';
  const chatId = String(message.chat.id);

  if (senderId !== allowedUserId) {
    await tg.sendMessage(chatId, 'Bot này là sổ chi tiêu cá nhân, không phục vụ tài khoản khác.');
    return;
  }

  const text = message.text.trim();
  if (text.startsWith('/')) {
    await handleSlashCommand(env.DB, tg, chatId, text);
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
      'Bạn cần tạo ít nhất một ví trước khi ghi giao dịch.\nVí dụ: <code>/wallet Tiền mặt CASH 500k</code>',
    );
    return;
  }

  const today = todayInTimezone(tz);
  const drafts = await parseTransactionMessages(env.AI, text, wallets, categories, today);
  if (drafts.length === 0) {
    await tg.sendMessage(
      chatId,
      'Chưa nhận diện được số tiền giao dịch. Ví dụ: <code>ăn phở 45k</code> hoặc gõ /help để xem lệnh.',
    );
    return;
  }

  const pendingPayload: PendingBatchTransactions = {
    drafts: drafts.map((d) => ({ ...d, requestId: newId() })),
  };

  const token = await createPendingAction(env.DB, chatId, 'CREATE_TRANSACTION', pendingPayload);
  ctx.waitUntil(pruneExpiredPendingActions(env.DB));

  const saveLabel =
    drafts.length > 1 ? `Lưu tất cả (${drafts.length})` : 'Lưu giao dịch';

  await tg.sendMessage(chatId, formatBatchDraftPreview(drafts), {
    inlineKeyboard: [
      [
        { text: saveLabel, callback_data: `confirm:${token}` },
        { text: 'Hủy', callback_data: `cancel:${token}` },
      ],
    ],
  });
}

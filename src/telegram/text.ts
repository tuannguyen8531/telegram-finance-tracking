import { logTask } from '../telemetry';
import { detectIntent } from '../ai/intent';
import { applyDraftEdit, parseTransactionMessages } from '../ai/parser';
import { listCategories } from '../db/categories';
import {
  cancelPendingAction,
  createPendingAction,
  findPendingActionByMessageId,
  pruneExpiredPendingActions,
  updatePendingAction,
} from '../db/pending';
import { getTimezone } from '../db/settings';
import { listWallets } from '../db/wallets';
import type { AppEnv, PendingBatchTransactions } from '../types';
import { newId } from '../utils/crypto';
import { todayInTimezone } from '../utils/datetime';
import type { TelegramClient } from './client';
import { handleSlashCommand } from './commands';
import { buildPreviewKeyboard, clarification, draftStatus } from './drafts';
import { preview as formatBatchDraftPreview } from './messages';

export async function routeText(
  env: AppEnv,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  tg: TelegramClient,
  chatId: string,
  text: string,
  mode: 'auto' | 'add' | 'ask',
  repliedToId?: number,
): Promise<void> {
  const pending = mode !== 'ask' && repliedToId
    ? await findPendingActionByMessageId<PendingBatchTransactions>(env.DB, chatId, repliedToId)
    : null;
  const contextEnabled = env.AI_CONTEXT_ENABLED === 'true';
  const intent = mode === 'auto' && !pending ? await detectIntent(env.AI, text, contextEnabled) : mode;
  if (intent === 'ask') {
    await handleSlashCommand(env.DB, env.AI, tg, chatId, '/ask ' + text, contextEnabled ? {
      userId: env.TELEGRAM_ALLOWED_USER_ID?.trim() || chatId, repliedToId,
    } : undefined);
    return;
  }
  if (intent === 'unknown') {
    logTask('choose_intent');
    const token = await createPendingAction(env.DB, chatId, 'CHOOSE_INTENT', contextEnabled ? { text, repliedToId } : { text });
    ctx.waitUntil(pruneExpiredPendingActions(env.DB));
    await tg.sendMessage(chatId, 'Bạn muốn ghi giao dịch hay hỏi về sổ?\n\n' + text.slice(0, 300), {
      inlineKeyboard: [[
        { text: 'Ghi giao dịch', callback_data: `intent:${token}:add` },
        { text: 'Hỏi về sổ', callback_data: `intent:${token}:ask` },
      ]],
    });
    return;
  }

  logTask(pending ? 'transaction_edit' : 'transaction_add');
  const [wallets, categories, tz] = await Promise.all([
    listWallets(env.DB),
    listCategories(env.DB),
    getTimezone(env.DB),
  ]);

  if (wallets.length === 0) {
    await tg.sendMessage(
      chatId,
      'Bạn cần tạo ít nhất một ví trước khi ghi giao dịch.\nVí dụ: /wallet add Tiền mặt | CASH | 500k',
    );
    return;
  }

  const today = todayInTimezone(tz);

  if (pending && repliedToId && pending.payload.drafts.length > 0) {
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
        'Chưa hiểu yêu cầu chỉnh sửa. Bạn có thể nhắn ngắn gọn như: 55k, hôm qua, ví VCB, hoặc ghi chú ăn trưa.',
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

    const updatedPreview = formatBatchDraftPreview(nextPayload.drafts);
    if (updatedPreview.length > 4000) {
      await tg.sendMessage(chatId, 'Nội dung quá dài. Bản nháp vẫn giữ nguyên.');
      return;
    }
    if (!await updatePendingAction(env.DB, pending.id, chatId, nextPayload)) {
      await tg.sendMessage(chatId, await draftStatus(env.DB, pending.id, chatId));
      return;
    }
    await tg.editMessageText(chatId, repliedToId, updatedPreview, {
      inlineKeyboard: buildPreviewKeyboard(pending.id, nextPayload.drafts),
    });
    await tg.sendMessage(chatId, 'Đã cập nhật bản nháp giao dịch ở trên.');
    return;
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
    await cancelPendingAction(env.DB, token, chatId);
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

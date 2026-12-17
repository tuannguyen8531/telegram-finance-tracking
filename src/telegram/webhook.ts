import { logTask } from '../telemetry';
import { tryMarkUpdateProcessed } from '../db/pending';
import type { AppEnv } from '../types';
import { handleCallbackQuery } from './callbacks';
import { TelegramClient } from './client';
import { handleSlashCommand } from './commands';
import { managementReply } from './management';
import { handleCsvDocument, handleImageMessage, handleVoiceMessage } from './media';
import { routeText } from './text';
import type { TelegramUpdate } from './types';

export type {
  TelegramDocument,
  TelegramPhotoSize,
  TelegramUpdate,
  TelegramVoice,
} from './types';
export { buildPreviewKeyboard } from './drafts';
export { pickBestPhotoFileId } from './media';

export class UpdateRegistrationError extends Error {}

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
  if (update.callback_query) {
    const data = update.callback_query.data;
    if (!data?.startsWith('intent:')) {
      logTask(data?.startsWith('confirm:') ? 'transaction_confirm' : 'callback');
    }
    await handleCallbackQuery(env, ctx, tg, update.callback_query);
    return;
  }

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

  if (hasVoice && voiceMedia) {
    logTask('ai_voice');
    await handleVoiceMessage(env, ctx, tg, chatId, voiceMedia);
    return;
  }

  if (hasCsvDocument && message.document) {
    logTask('csv_import');
    await handleCsvDocument(env, ctx, tg, chatId, message.document);
    return;
  }

  if (hasPhoto || hasImageDocument) {
    logTask('ai_image');
    await handleImageMessage(env, ctx, tg, chatId, message, hasPhoto);
    return;
  }

  const text = (message.text ?? '').trim();
  const add = /^\/add(?:@\w+)?(?=\s|$)/i.exec(text);
  if (add) {
    const input = text.slice(add[0].length).trim();
    if (!input) {
      await tg.sendMessage(chatId, 'Cú pháp: /add <giao dịch>\nVí dụ: /add Tiền ăn 40k');
      return;
    }
    await routeText(env, ctx, tg, chatId, input, 'add');
    return;
  }
  const command = text.startsWith('/') ? text : managementReply(message.reply_to_message, env.TELEGRAM_BOT_TOKEN, text);
  if (command) {
    if (/^\/(balance|wallet)(?:@\w+)?$/i.test(command)) logTask('balance');
    else if (!/^\/ask(?:@\w+)?(?=\s|$)/i.test(command)) logTask('command');
    await handleSlashCommand(env.DB, env.AI, tg, chatId, command, env.AI_CONTEXT_ENABLED === 'true' ? {
      userId: String(message.from!.id), repliedToId: message.reply_to_message?.message_id,
    } : undefined);
    return;
  }
  await routeText(env, ctx, tg, chatId, text, 'auto', message.reply_to_message?.message_id);
}

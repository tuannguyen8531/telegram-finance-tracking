import { LIMITS_CONFIG } from '../config';
import {
  bytesToDataUrl,
  parseTransactionImage,
  parseTransactionMessages,
  transcribeVietnameseAudio,
} from '../ai/parser';
import { listCategories } from '../db/categories';
import {
  createPendingAction,
  pruneExpiredPendingActions,
  updatePendingAction,
} from '../db/pending';
import { getTimezone } from '../db/settings';
import { listWallets } from '../db/wallets';
import type { AppEnv, PendingBatchTransactions } from '../types';
import { newId } from '../utils/crypto';
import { parseTransactionsCsv } from '../utils/csv';
import { todayInTimezone } from '../utils/datetime';
import type { InlineKeyboardButton, TelegramClient } from './client';
import { buildPreviewKeyboard, clarification } from './drafts';
import {
  batchTotals,
  preview as formatBatchDraftPreview,
  transactionList,
} from './messages';
import type {
  TelegramDocument,
  TelegramPhotoSize,
  TelegramUpdate,
  TelegramVoice,
} from './types';

const MAX_PHOTO_DIMENSION = LIMITS_CONFIG.telegramMaxPhotoDimension;
const MAX_PHOTO_BYTES = 2_500_000;
const MAX_IMAGE_DOCUMENT_BYTES = LIMITS_CONFIG.telegramMaxFileBytes;
const MAX_VOICE_BYTES = LIMITS_CONFIG.telegramMaxFileBytes;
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

export async function handleVoiceMessage(
  env: AppEnv,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  tg: TelegramClient,
  chatId: string,
  voiceMedia: TelegramVoice,
): Promise<void> {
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
      'Bạn cần tạo ít nhất một ví trước khi ghi giao dịch.\nVí dụ: /wallet add Tiền mặt | CASH | 500k',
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
            `Nghe được: "${transcript}"\n\n${clarification(transcript, today)}`,
          );
          return;
        }

        const previewText = `Nghe được: "${transcript}"\n\n${formatBatchDraftPreview(drafts)}`;
        if (previewText.length > 4000) {
          await replyVoiceResult('Bản xem trước quá dài. Hãy chia thành các tin nhắn ngắn hơn.');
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
}

export async function handleCsvDocument(
  env: AppEnv,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  tg: TelegramClient,
  chatId: string,
  document: TelegramDocument,
): Promise<void> {
  if (document.file_size && document.file_size > MAX_CSV_DOCUMENT_BYTES) {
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
      'Bạn cần tạo ít nhất một ví trước khi nhập CSV.\nVí dụ: /wallet add Tiền mặt | CASH | 500k',
    );
    return;
  }

  const downloaded = await tg.downloadFile(document.file_id, MAX_CSV_DOCUMENT_BYTES);
  if (!downloaded) {
    await tg.sendMessage(chatId, 'Không thể tải tệp CSV từ Telegram. Vui lòng thử gửi lại.');
    return;
  }

  const csvText = new TextDecoder('utf-8').decode(downloaded.bytes);
  const today = todayInTimezone(tz);
  const parsed = parseTransactionsCsv(csvText, wallets, categories, today);

  if (parsed.drafts.length === 0) {
    const errLines = parsed.errors.slice(0, 6).map((e) => `${e}`);
    await tg.sendMessage(
      chatId,
      ['Không thể nhập tệp CSV', '', ...errLines].join('\n'),
    );
    return;
  }

  const pendingPayload: PendingBatchTransactions = { drafts: parsed.drafts };
  const token = await createPendingAction(env.DB, chatId, 'CREATE_TRANSACTION', pendingPayload);
  ctx.waitUntil(pruneExpiredPendingActions(env.DB));

  const previewLines = [
    `Xác nhận nhập CSV (${parsed.drafts.length}/${parsed.totalRows} dòng hợp lệ)`,
    '',
    batchTotals(parsed.drafts),
    '', transactionList(parsed.drafts.slice(0, 5), true),
    ...(parsed.drafts.length > 5
      ? [`... và ${parsed.drafts.length - 5} giao dịch khác.`]
      : []),
  ];

  if (parsed.errors.length > 0) {
    previewLines.push(
      '',
      `Bỏ qua ${parsed.errors.length} dòng lỗi`,
      ...parsed.errors.slice(0, 5).map((e) => `${e}`),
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
}

export async function handleImageMessage(
  env: AppEnv,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  tg: TelegramClient,
  chatId: string,
  message: NonNullable<TelegramUpdate['message']>,
  hasPhoto: boolean,
): Promise<void> {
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
      'Bạn cần tạo ít nhất một ví trước khi ghi giao dịch.\nVí dụ: /wallet add Tiền mặt | CASH | 500k',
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
            'Chưa nhận diện được giao dịch tài chính từ ảnh này. Bạn có thể chụp rõ hơn phần tổng tiền hoặc gửi kèm chú thích (ví dụ: ăn trưa 50k).',
          );
          return;
        }

        const previewText = formatBatchDraftPreview(drafts);
        if (previewText.length > 4000) {
          await replyResult('Bản xem trước quá dài. Hãy chia thành các tin nhắn ngắn hơn.');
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
            event: 'telegram_photo_ocr_error',
            error: err instanceof Error ? err.name : 'UnknownError',
          }),
        );
        await replyResult('Đã xảy ra lỗi khi đọc ảnh hóa đơn. Vui lòng thử lại sau.');
      }
    })(),
  );
}

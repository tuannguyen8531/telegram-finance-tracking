export interface InlineKeyboardButton {
  text: string;
  callback_data: string;
}

export interface SendMessageOptions {
  parseMode?: 'HTML';
  inlineKeyboard?: InlineKeyboardButton[][];
}

export interface DownloadedTelegramFile {
  bytes: Uint8Array;
  mimeType: string;
}

const DEFAULT_MAX_FILE_BYTES = 4 * 1024 * 1024;

function inferImageMimeType(filePath: string, headerContentType: string | null): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (headerContentType && headerContentType.toLowerCase().startsWith('image/')) {
    return headerContentType.split(';')[0]?.trim() || 'image/jpeg';
  }
  return 'image/jpeg';
}

export class TelegramClient {
  private readonly baseUrl: string;
  private readonly fileBaseUrl: string;

  constructor(botToken: string) {
    this.baseUrl = `https://api.telegram.org/bot${botToken}`;
    this.fileBaseUrl = `https://api.telegram.org/file/bot${botToken}`;
  }

  async sendMessage(
    chatId: string | number,
    text: string,
    options?: SendMessageOptions,
  ): Promise<number | null> {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      text,
      parse_mode: options?.parseMode ?? 'HTML',
    };

    if (options?.inlineKeyboard) {
      body.reply_markup = {
        inline_keyboard: options.inlineKeyboard,
      };
    }

    const res = await fetch(`${this.baseUrl}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      console.error(
        JSON.stringify({
          event: 'telegram_send_message_failed',
          status: res.status,
        }),
      );
      return null;
    }

    try {
      const data = (await res.json()) as { ok?: boolean; result?: { message_id?: number } };
      return typeof data.result?.message_id === 'number' ? data.result.message_id : null;
    } catch {
      return null;
    }
  }

  async editMessageText(
    chatId: string | number,
    messageId: number,
    text: string,
    options?: SendMessageOptions,
  ): Promise<void> {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: options?.parseMode ?? 'HTML',
    };

    if (options?.inlineKeyboard) {
      body.reply_markup = {
        inline_keyboard: options.inlineKeyboard,
      };
    }

    const res = await fetch(`${this.baseUrl}/editMessageText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      console.error(
        JSON.stringify({
          event: 'telegram_edit_message_failed',
          status: res.status,
        }),
      );
    }
  }

  async downloadFile(
    fileId: string,
    maxBytes = DEFAULT_MAX_FILE_BYTES,
  ): Promise<DownloadedTelegramFile | null> {
    const metaRes = await fetch(
      `${this.baseUrl}/getFile?file_id=${encodeURIComponent(fileId)}`,
    );
    if (!metaRes.ok) {
      console.error(
        JSON.stringify({
          event: 'telegram_get_file_failed',
          status: metaRes.status,
        }),
      );
      return null;
    }

    const meta = (await metaRes.json()) as {
      ok?: boolean;
      result?: { file_path?: string; file_size?: number };
    };
    const filePath = meta.result?.file_path;
    if (!meta.ok || !filePath) {
      return null;
    }
    if (typeof meta.result?.file_size === 'number' && meta.result.file_size > maxBytes) {
      return null;
    }

    const fileRes = await fetch(`${this.fileBaseUrl}/${filePath}`);
    if (!fileRes.ok) {
      console.error(
        JSON.stringify({
          event: 'telegram_download_file_failed',
          status: fileRes.status,
        }),
      );
      return null;
    }

    const buffer = await fileRes.arrayBuffer();
    if (buffer.byteLength === 0 || buffer.byteLength > maxBytes) {
      return null;
    }

    return {
      bytes: new Uint8Array(buffer),
      mimeType: inferImageMimeType(filePath, fileRes.headers.get('content-type')),
    };
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    await fetch(`${this.baseUrl}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        text,
      }),
    });
  }

  async sendDocument(
    chatId: string | number,
    filename: string,
    content: string,
    caption?: string,
  ): Promise<void> {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append(
      'document',
      new Blob([content], { type: 'text/csv;charset=utf-8' }),
      filename,
    );
    if (caption) {
      form.append('caption', caption);
    }

    const res = await fetch(`${this.baseUrl}/sendDocument`, {
      method: 'POST',
      body: form,
    });

    if (!res.ok) {
      console.error(
        JSON.stringify({
          event: 'telegram_send_document_failed',
          status: res.status,
        }),
      );
    }
  }
}

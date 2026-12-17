import { LIMITS_CONFIG } from '../config';

export interface InlineKeyboardButton {
  text: string;
  callback_data: string;
}

export interface SendMessageOptions {
  onPageSent?: (id: number) => void;
  replyPlaceholder?: string;
  inlineKeyboard?: InlineKeyboardButton[][];
}

export interface DownloadedTelegramFile {
  bytes: Uint8Array;
  mimeType: string;
}

const DEFAULT_MAX_FILE_BYTES = LIMITS_CONFIG.telegramMaxFileBytes;
const TELEGRAM_API_TIMEOUT_MS = 10_000;
const TELEGRAM_FILE_TIMEOUT_MS = 20_000;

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

// Prefer whole entries, then whole lines. Never split a UTF-16 surrogate pair.
function splitMessage(text: string): string[] {
  const pages = [];
  while (text.length > 4096) {
    let end = text.lastIndexOf('\n\n', 4096);
    if (end < 1) end = text.lastIndexOf('\n', 4096);
    if (end < 1) end = /[\uD800-\uDBFF]/.test(text[4095]!) ? 4095 : 4096;
    pages.push(text.slice(0, end));
    text = text.slice(end).replace(/^\n+/, '');
  }
  if (text) pages.push(text);
  return pages;
}

// Telegram offsets and JS string indices both count UTF-16 units. Match on each page.
export function codeEntities(text: string) {
  const entities: Array<{ type: string; offset: number; length: number }> = [];
  // A command with arguments is one copy target, including dates and amounts.
  // Leave standalone commands to Telegram's native command handling.
  const command = /(?:^|: |Dùng |Khôi phục bằng | hoặc |, )(\/[a-z_]+ (?!hoặc |để )[^,\n]+?)(?= hoặc \/|, \/|, hoặc \/| \(lấy từ lệnh |\.?$)/gm;
  const amount = /(?<![\d.])([+-]?\d{1,3}(?:\.\d{3})*) đ(?!\p{L})/gu;
  const id = /(?:^| \| )Mã(?: giao dịch)?: ([a-zA-Z0-9_-]+)$/gm;
  const listId = /^(?:• |\d+\. )([a-f0-9]{8}|(?:rec|debt)-[a-zA-Z0-9_-]+)(?= \| )/gm;
  for (const pattern of [command, amount, id, listId]) {
    if (pattern === command && !text.includes('/')) continue;
    if (pattern === amount && !text.includes(' đ')) continue;
    if (pattern === id && !text.includes('Mã')) continue;
    if (pattern === listId && !text.includes(' | ')) continue;
    // matchAll produces disjoint matches. Only earlier patterns can overlap.
    const previousCount = entities.length;
    for (const match of text.matchAll(pattern)) {
      const value = match[1] ?? match[0];
      const offset = match.index + match[0].indexOf(value);
      let overlap = false;
      for (let i = 0; i < previousCount; i++) {
        const e = entities[i]!;
        if (offset < e.offset + e.length && offset + value.length > e.offset) {
          overlap = true;
          break;
        }
      }
      if (overlap) continue;
      entities.push({ type: 'code', offset, length: value.length });
    }
  }
  return entities.length ? entities.sort((a, b) => a.offset - b.offset) : undefined;
}

export function messageEntities(text: string) {
  const entities = codeEntities(text) ?? [];
  const overlaps = (offset: number, length: number) =>
    entities.some(e => offset < e.offset + e.length && offset + length > e.offset);
  const addBold = (offset: number, length: number) => {
    if (length > 0 && !overlaps(offset, length)) {
      entities.push({ type: 'bold', offset, length });
    }
  };

  // Bold standalone top title followed by a blank line
  const firstBreak = text.indexOf('\n\n');
  if (firstBreak > 0 && firstBreak <= 80) {
    const firstLine = text.slice(0, firstBreak);
    if (!firstLine.includes('\n') && !/^[\/•\d]/.test(firstLine)) {
      addBold(0, firstLine.length);
    }
  }

  // Bold section headers & key summary labels
  const heading = /^(?:Ngày \d{2}\/\d{2}\/\d{4}|(?:Thu nhập|Chi tiêu) theo danh mục|Danh mục (?:thu nhập|chi tiêu)|Chi tiêu nhiều nhất tuần này|Cảnh báo ngân sách[^\n]*|Ngân sách tháng \d{2}\/\d{4}|Lịch định kỳ chưa thể ghi)$/gm;
  for (const match of text.matchAll(heading)) {
    addBold(match.index, match[0].length);
  }
  for (const match of text.matchAll(/^Tổng tài sản(?=:)/gm)) {
    addBold(match.index, match[0].length);
  }

  return entities.length ? entities.sort((a, b) => a.offset - b.offset) : undefined;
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
    const pages = splitMessage(text);
    let id: number | null = null;
    for (const [index, page] of pages.entries()) {
      id = await this.sendPage(chatId, page, index === pages.length - 1 ? options : undefined);
      if (id === null) break;
      options?.onPageSent?.(id);
    }
    return id;
  }

  private async sendPage(
    chatId: string | number,
    text: string,
    options?: SendMessageOptions,
  ): Promise<number | null> {
    const body: Record<string, unknown> = {
      chat_id: chatId,
      text,
      entities: messageEntities(text),
      link_preview_options: { is_disabled: true },
    };

    if (options?.replyPlaceholder) {
      body.reply_markup = { force_reply: true, input_field_placeholder: options.replyPlaceholder };
    } else if (options?.inlineKeyboard) {
      body.reply_markup = {
        inline_keyboard: options.inlineKeyboard,
      };
    }

    const res = await fetch(`${this.baseUrl}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TELEGRAM_API_TIMEOUT_MS),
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
    const [first, ...rest] = splitMessage(text);
    const body: Record<string, unknown> = {
      chat_id: chatId,
      message_id: messageId,
      text: first,
      entities: messageEntities(first ?? ''),
      link_preview_options: { is_disabled: true },
    };

    if (options?.inlineKeyboard && !rest.length) {
      body.reply_markup = {
        inline_keyboard: options.inlineKeyboard,
      };
    }

    const res = await fetch(`${this.baseUrl}/editMessageText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TELEGRAM_API_TIMEOUT_MS),
    });

    if (!res.ok) {
      console.error(
        JSON.stringify({
          event: 'telegram_edit_message_failed',
          status: res.status,
        }),
      );
      if (!options?.inlineKeyboard) throw new Error('Telegram edit failed');
      return;
    }
    for (const [index, page] of rest.entries()) {
      if (await this.sendPage(chatId, page, index === rest.length - 1 ? options : undefined) === null) break;
    }
  }

  async downloadFile(
    fileId: string,
    maxBytes = DEFAULT_MAX_FILE_BYTES,
  ): Promise<DownloadedTelegramFile | null> {
    const metaRes = await fetch(
      `${this.baseUrl}/getFile?file_id=${encodeURIComponent(fileId)}`,
      { signal: AbortSignal.timeout(TELEGRAM_API_TIMEOUT_MS) },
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

    const fileRes = await fetch(`${this.fileBaseUrl}/${filePath}`, {
      signal: AbortSignal.timeout(TELEGRAM_FILE_TIMEOUT_MS),
    });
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
      signal: AbortSignal.timeout(TELEGRAM_API_TIMEOUT_MS),
    });
  }

  async sendDocument(
    chatId: string | number,
    filename: string,
    content: string,
    caption?: string,
  ): Promise<boolean> {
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

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/sendDocument`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(TELEGRAM_FILE_TIMEOUT_MS),
      });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'telegram_send_document_failed',
          reason: err instanceof Error ? err.name : 'UnknownError',
        }),
      );
      return false;
    }

    if (!res.ok) {
      console.error(
        JSON.stringify({
          event: 'telegram_send_document_failed',
          status: res.status,
        }),
      );
      return false;
    }

    return true;
  }
}

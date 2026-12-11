export interface InlineKeyboardButton {
  text: string;
  callback_data: string;
}

export interface SendMessageOptions {
  parseMode?: 'HTML';
  inlineKeyboard?: InlineKeyboardButton[][];
}

export class TelegramClient {
  private readonly baseUrl: string;

  constructor(botToken: string) {
    this.baseUrl = `https://api.telegram.org/bot${botToken}`;
  }

  async sendMessage(
    chatId: string | number,
    text: string,
    options?: SendMessageOptions,
  ): Promise<void> {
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
    }
  }

  async editMessageText(
    chatId: string | number,
    messageId: number,
    text: string,
  ): Promise<void> {
    const res = await fetch(`${this.baseUrl}/editMessageText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: 'HTML',
      }),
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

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
      from?: { id: number };
      text?: string;
      message_id: number;
    };
  };
  callback_query?: {
    id: string;
    from: { id: number };
    message?: {
      text?: string;
      message_id: number;
      chat: { id: number };
    };
    data?: string;
  };
}

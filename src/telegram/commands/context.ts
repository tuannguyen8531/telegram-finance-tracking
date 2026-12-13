import type { TelegramClient } from '../client';

export interface CommandContext {
  db: D1Database;
  ai: Ai;
  tg: TelegramClient;
  chatId: string;
  cmd: string;
  root: string;
  rest: string[];
  argsText: string;
  today: string;
  currentMonth: string;
  budgetMonth: string | null;
}

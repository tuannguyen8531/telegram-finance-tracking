import { moneyInClause, splitClauses, transactionDate } from '../ai/vietnamese';
import type { ParsedTransactionDraft } from '../types';
import type { InlineKeyboardButton } from './client';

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

export function chunkButtons(
  buttons: InlineKeyboardButton[],
  perRow = 2,
): InlineKeyboardButton[][] {
  const rows: InlineKeyboardButton[][] = [];
  for (let i = 0; i < buttons.length; i += perRow) {
    rows.push(buttons.slice(i, i + perRow));
  }
  return rows;
}

// Closed drafts keep only a status until the existing expiry cleanup.
export async function draftStatus(db: D1Database, token: string, chatId: string): Promise<string> {
  const row = await db.prepare(
    'SELECT action_type, expires_at FROM telegram_pending_actions WHERE id = ? AND chat_id = ?',
  ).bind(token, chatId).first<{ action_type: string; expires_at: string }>();
  if (!row) return 'Bản nháp không còn khả dụng. Kiểm tra bằng /recent.';
  if (row.action_type === 'SAVED') return 'Giao dịch đã được lưu. Xem bằng /recent.';
  if (row.action_type === 'CANCELLED') return 'Bản nháp đã bị hủy.';
  if (row.expires_at < new Date().toISOString()) return 'Bản nháp đã hết hạn. Hãy gửi lại nội dung.';
  return 'Bản nháp đã thay đổi. Hãy kiểm tra lại.';
}

export function clarification(text: string, today: string): string {
  for (const clause of splitClauses(text)) {
    if (transactionDate(clause, today) === null) {
      return 'Chưa xác định được ngày hợp lệ. Vui lòng gửi lại với ngày cụ thể (DD/MM/YYYY), không sau hôm nay.';
    }
    const { price, ambiguous } = moneyInClause(clause);
    if (!price || ambiguous) {
      return `Chưa rõ số tiền cho “${clause.slice(0, 100)}”. Chưa lưu khoản nào. Vui lòng gửi lại đầy đủ, ví dụ: phở 45k, cà phê 25k.`;
    }
  }
  return 'Chưa thể xác nhận đủ các khoản. Vui lòng tách thành từng tin nhắn, ví dụ: ăn phở 45k.';
}

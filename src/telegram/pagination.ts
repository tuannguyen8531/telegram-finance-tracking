import { getPeriodSummary, listTransactionPage } from '../db/transactions';
import { getEffectiveDefaultWalletId } from '../db/wallets';
import { AppError } from '../errors';
import { formatDisplayDate, formatDisplayMonth, isValidCalendarDate, isValidMonth } from '../utils/datetime';
import type { InlineKeyboardButton, TelegramClient } from './client';
import { summaryText, transactionList } from './messages';

const SIZE = 10;
type View = { text: string; inlineKeyboard: InlineKeyboardButton[][] };
type Period = { fromDate: string; toDate: string; title: string };

function period(key: string): Period | undefined {
  const value = key.slice(1);
  if (key.startsWith('m') && isValidMonth(value)) {
    const last = new Date(Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5)), 0)).getUTCDate();
    return { fromDate: value + '-01', toDate: value + '-' + last, title: 'tháng ' + formatDisplayMonth(value) };
  }
  if (/^y\d{4}$/.test(key)) {
    return { fromDate: value + '-01-01', toDate: value + '-12-31', title: 'năm ' + value };
  }
  if (/^(d\d{4}-\d\d-\d\d|b\d{4}-\d\d-\d\d_\d{4}-\d\d-\d\d)$/.test(key)) {
    const [fromDate = '', toDate = fromDate] = value.split('_');
    if (isValidCalendarDate(fromDate) && isValidCalendarDate(toDate)) {
      const title = fromDate === toDate ? 'ngày ' + formatDisplayDate(fromDate)
        : `từ ${formatDisplayDate(fromDate)} đến ${formatDisplayDate(toDate)}`;
      return { fromDate, toDate, title };
    }
  }
  return undefined;
}

// Page zero is the report. Only ASCII goes into callback_data (64 bytes).
function button(text: string, key: string, page = 0, total = 0, cursor = 0): InlineKeyboardButton {
  return { text, callback_data: `pg:${key}:${page}:${total}:${cursor}` };
}

// Omit whole category rows instead of cutting a monetary amount in half.
function fitReport(report: string, limit: number): string {
  if (report.length <= limit) return report;
  const suffix = '\nĐã rút gọn danh sách danh mục.';
  return report.slice(0, report.lastIndexOf('\n', limit - suffix.length)) + suffix;
}

function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
}

async function render(db: D1Database, key: string, search: string, page: number, total = 0, cursor = 0): Promise<View> {
  const range = period(key);
  const daily = key.startsWith('d');
  const recent = /^r(?:[1-9]|[12]\d|30)?$/.test(key);
  if ((!range && !recent && !(key === 's' && search)) || (page === 0 && !range)) {
    throw new AppError('VALIDATION_ERROR', 'Không tìm thấy bộ lọc. Hãy gửi lại lệnh.');
  }
  const inlineKeyboard: InlineKeyboardButton[][] = [];
  let heading = recent ? 'Giao dịch gần nhất' : `Tìm kiếm: ${search}`;
  if (range) {
    heading = 'Giao dịch ' + range.title;
    if (!page || (daily && page === 1)) {
      const summary = await getPeriodSummary(db, range);
      total = summary.count + summary.transferCount;
      const report = summaryText(range.title, summary);
      if (!daily || !total) {
        if (total) inlineKeyboard.push([button(`Xem ${total} giao dịch`, key, 1, total)]);
        return { text: fitReport(report, 4000), inlineKeyboard };
      }
      page = 1;
      heading = fitReport(report, 1200) + '\n\nChi tiết giao dịch';
    }
  }
  const cap = recent ? Number(key.slice(1)) : 0;
  const size = cap ? Math.min(SIZE, cap - (page - 1) * SIZE) : SIZE;
  if (size <= 0 || page < 1) throw new AppError('VALIDATION_ERROR', 'Trang không hợp lệ.');

  // One lookahead row avoids a separate COUNT over all notes or the entire ledger.
  const [rows, defaultWalletId] = await Promise.all([
    listTransactionPage(db, { ...range, search, limit: size + 1 }, cursor),
    getEffectiveDefaultWalletId(db),
  ]);
  if (!rows.length) {
    if (cursor) throw new AppError('NOT_FOUND', 'Danh sách đã thay đổi. Hãy gửi lại lệnh.');
    if (range) inlineKeyboard.push([button('Quay lại báo cáo', key)]);
    const text = search ? `Không tìm thấy giao dịch nào khớp với "${search}".`
      : 'Chưa có giao dịch nào được ghi nhận.';
    return { text, inlineKeyboard };
  }
  const entries = rows.slice(0, size);
  if (cursor < 0) entries.reverse();
  const hasNext = (cursor < 0 || rows.length > size) && (!cap || page * SIZE < cap);
  if (recent && !hasNext && page === 1) heading = `${entries.length} giao dịch gần nhất`;
  const nav: InlineKeyboardButton[] = [];
  if (page > 1) nav.push(button('Trang trước', key, page - 1, total, -entries[0]!.cursor));
  if (page > 1 || hasNext) {
    const pages = total ? Math.ceil(total / SIZE) : 0;
    const label = pages >= page && (pages > page) === hasNext ? `${page}/${pages}` : `Trang ${page}`;
    nav.push({ text: label, callback_data: 'pg:current' });
    if (hasNext) nav.push(button('Trang sau', key, page + 1, total, entries.at(-1)!.cursor));
    inlineKeyboard.push(nav);
  }
  if (range && !daily) inlineKeyboard.push([button('Quay lại báo cáo', key)]);
  const hint = recent ? '\n\nDùng /edit <mã> ... hoặc /delete <mã>.' : '';
  let detail = transactionList(entries, false, defaultWalletId);
  // Keep navigation on one message even for imported notes with thousands of characters.
  if (heading.length + detail.length + hint.length > 4050) {
    detail = transactionList(entries.map(t => ({
      ...t, note: shorten(t.note, 60), categoryName: shorten(t.categoryName, 32),
      walletName: shorten(t.walletName, 32), toWalletName: shorten(t.toWalletName, 32),
    })), false, defaultWalletId);
  }
  const text = heading + '\n\n' + detail + hint;
  if (text.length > 4096) throw new AppError('VALIDATION_ERROR', 'Nội dung quá dài. Hãy dùng từ khóa ngắn hơn.');
  return { text, inlineKeyboard };
}

export async function sendBrowser(db: D1Database, tg: TelegramClient, chat: string, key: string, search = '') {
  const view = await render(db, key, search, key.startsWith('r') || key === 's' ? 1 : 0);
  await tg.sendMessage(chat, view.text, view.inlineKeyboard.length ? view : undefined);
}

export async function navigateBrowser(
  db: D1Database, tg: TelegramClient, chat: string, messageId: number,
  callbackId: string, data: string, text = '',
) {
  if (data === 'pg:current') return tg.answerCallbackQuery(callbackId);
  const match = /^pg:([a-z0-9_-]{1,22}):(\d{1,9}):(\d{1,9}):(-?\d{1,16})$/.exec(data);
  if (!match || !Number.isSafeInteger(Number(match[4]))) {
    return tg.answerCallbackQuery(callbackId, 'Trang không hợp lệ.');
  }
  const key = match[1]!;
  // Telegram returns our original message. Keep arbitrary UTF-8 searches out of the button.
  const search = key === 's' ? /^Tìm kiếm: ([^\n]+)/.exec(text)?.[1] ?? '' : '';
  let view: View;
  try {
    view = await render(db, key, search, Number(match[2]), Number(match[3]), Number(match[4]));
  } catch (err) {
    return tg.answerCallbackQuery(callbackId, err instanceof AppError ? err.message : 'Không tải được trang. Hãy thử lại.');
  }
  await tg.answerCallbackQuery(callbackId);
  await tg.editMessageText(chat, messageId, view.text, view);
}

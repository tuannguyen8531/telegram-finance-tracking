import { DEFAULT_TIMEZONE } from '../config';
import { isValidCalendarDate, shiftDays } from '../utils/datetime';
import { normalizeVietnamese, parseVietnameseAmount } from '../utils/format';

const numbers = ['khong', 'mot', 'hai', 'ba', 'bon', 'nam', 'sau', 'bay', 'tam', 'chin', 'muoi'];
const weekdays = ['hai', 'ba', 'tu', 'nam', 'sau', 'bay', 'nhat'];

function monday(today: string): string {
  return shiftDays(today, -((new Date(today).getUTCDay() + 6) % 7));
}

export function calendarPrompt(today: string, timezone: string = DEFAULT_TIMEZONE): string {
  const start = monday(today);
  const end = shiftDays(today.slice(0, 8) + '01', -1);
  return [
    `Hôm nay ${today} theo ${timezone}. Hôm qua ${shiftDays(today, -1)}, hôm kia ${shiftDays(today, -2)}.`,
    `Tuần bắt đầu thứ Hai. Tuần này ${start} đến ${shiftDays(start, 6)}, tuần trước ${shiftDays(start, -7)} đến ${shiftDays(start, -1)}.`,
    `Tháng trước ${end.slice(0, 8)}01 đến ${end}. Không đoán ngày mơ hồ, không trả ngày tương lai.`,
    'VND: 45k = 45 nghìn = 45 ngàn = 45000. 40m = 40M = 40tr = 40 củ = 40000000. 1m5 = 1tr5 = 1.5tr = 1500000. 2 triệu rưỡi = 2500000.',
    'Phân biệt mét và triệu theo ngữ cảnh. Mua dây điện 40m hết 500k là chi 500000. Không bỏ sót khoản hoặc tự điền số tiền thiếu.',
  ].join('\n');
}

// undefined means no date supplied. null means the user must clarify the date.
export function transactionDate(text: string, today: string, normalized = normalizeVietnamese(text)): string | null | undefined {
  const s = normalized.replace(/\s+/g, ' ');
  const iso = s.match(/\b\d{4}-\d{2}-\d{2}\b/);
  const dmy = s.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  const week = s.match(/\b(thu (hai|ba|tu|nam|sau|bay|[2-7])|chu nhat|cn) tuan (truoc|nay)\b/);
  const days = s.match(/\b(\d{1,4}|mot|hai|ba|bon|nam|sau|bay|tam|chin|muoi) ngay truoc\b/);
  const month = s.match(/\b(dau|cuoi|ngay (\d{1,2})) thang truoc\b/);
  let date: string;
  if (iso) date = iso[0];
  else if (dmy) date = `${dmy[3] ?? today.slice(0, 4)}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`;
  else if (week) {
    const day = week[2] ?? 'nhat';
    const offset = /^\d$/.test(day) ? Number(day) - 2 : weekdays.indexOf(day);
    date = shiftDays(monday(today), offset - (week[3] === 'truoc' ? 7 : 0));
  } else if (days) {
    const n = days[1]!;
    date = shiftDays(today, -(/^\d+$/.test(n) ? Number(n) : numbers.indexOf(n)));
  } else if (month) {
    const end = shiftDays(today.slice(0, 8) + '01', -1);
    date = month[1] === 'cuoi' ? end : end.slice(0, 8) + (month[2] ?? '01').padStart(2, '0');
  } else if (/\bhom kia\b/.test(s)) date = shiftDays(today, -2);
  else if (/\bhom qua\b/.test(s)) date = shiftDays(today, -1);
  else if (/\bhom nay\b/.test(s)) date = today;
  else if (/\b(hom (truoc|sau)|ngay (kia|mai|truoc|\d+)|thu (hai|ba|tu|nam|sau|bay|[2-7])|chu nhat|tuan (sau|nay|truoc)|thang (truoc|sau)|ngay nua)\b/.test(s)) return null;
  else return undefined;
  return isValidCalendarDate(date) && date <= today ? date : null;
}

export function splitClauses(text: string): string[] {
  // A comma after a time prefix is punctuation, not an additional transaction.
  return text.replace(/(hôm qua|hôm kia|hôm nay|tuần trước|tuần này|tháng trước|ngày trước|\d{1,2}\/\d{1,2}(?:\/\d{4})?),\s+/giu, '$1 ')
    .split(/\r?\n|;|,\s+/).map(part => part.trim()).filter(Boolean);
}

// Keep positions in the original token array so the note retains quantities and lengths.
export function moneyInClause(text: string, norm = normalizeVietnamese(text), tokens = text.trim().split(/\s+/)) {
  const candidates: { amount: number; index: number; length: number; metres: boolean; explicit: boolean }[] = [];
  const measurement = /\b(day dien|day cap|day thung|vai|ong nuoc|chieu dai|dai|met)\b/.test(norm);
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (!/^[+\-("']*\d/.test(token) || /\d[/-]\d/.test(token)) continue;
    const prev = normalizeVietnamese(tokens[i - 1] ?? '');
    const next = normalizeVietnamese(tokens[i + 1] ?? '').replace(/[.,!?;:]+$/, '');
    if (/^\d+$/.test(token) && (['thu', 'ngay', 'thang'].includes(prev) || next === 'ngay')) continue;
    let length = 1;
    if (/^[+-]?[\d.,]+$/.test(token) && /^(k|nghin|ngan|tr|trieu|m|cu|vnd|d)$/.test(next)) {
      length = next === 'trieu' && normalizeVietnamese(tokens[i + 2] ?? '').startsWith('ruoi') ? 3 : 2;
    }
    const raw = tokens.slice(i, i + length).join(' ');
    const amount = parseVietnameseAmount(raw);
    if (amount === null || amount === 0) continue;
    const metres = /\d\s*m[.,!?]*$/i.test(raw) && measurement && !/^(het|gia|tra|ton)$/.test(prev);
    candidates.push({ amount: Math.abs(amount), index: i, length, metres, explicit: /[a-zđ]/i.test(raw) });
    i += length - 1;
  }

  const prices = candidates.filter(c => !c.metres);
  const explicit = prices.filter(c => c.explicit);
  const options = explicit.length ? explicit : prices;
  return {
    price: options.length === 1 ? options[0] : undefined,
    hasMeasurement: candidates.some(c => c.metres),
    ambiguous: options.length > 1,
  };
}

import { DEFAULT_TIMEZONE } from '../config';

export { DEFAULT_TIMEZONE };

export function nowIso(): string {
  return new Date().toISOString();
}

let cachedFormatter: { zone: string; formatter: Intl.DateTimeFormat } | undefined;

export function todayInTimezone(timeZone: string = DEFAULT_TIMEZONE, now: Date = new Date()): string {
  if (cachedFormatter?.zone !== timeZone) {
    cachedFormatter = {
      zone: timeZone,
      formatter: new Intl.DateTimeFormat('en-CA', {
        timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      }),
    };
  }
  return cachedFormatter.formatter.format(now);
}

export function currentMonthInTimezone(timeZone: string = DEFAULT_TIMEZONE, now: Date = new Date()): string {
  return todayInTimezone(timeZone, now).slice(0, 7);
}

export function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function isValidMonth(value: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(value)) {
    return false;
  }
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

export function shiftDays(dateStr: string, deltaDays: number): string {
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const d = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, Number(dayStr) + deltaDays));
  return d.toISOString().slice(0, 10);
}

function normalizeAsciiLower(value: string): string {
  return value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Parses flexible date inputs into YYYY-MM-DD:
 * - YYYY-MM-DD
 * - DD/MM/YYYY or DD/MM (defaults to today's year)
 * - "hôm nay", "hôm qua", "hôm kia"
 */
export function parseFlexibleDate(raw: string, today: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (isValidCalendarDate(trimmed)) {
    return trimmed;
  }

  const norm = normalizeAsciiLower(trimmed);
  if (norm === 'hom nay') return today;
  if (norm === 'hom qua') return shiftDays(today, -1);
  if (norm === 'hom kia') return shiftDays(today, -2);

  const dmy = trimmed.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/);
  if (dmy?.[1] && dmy[2]) {
    const year = dmy[3] ? Number(dmy[3]) : Number(today.slice(0, 4));
    const candidate = `${year}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    return isValidCalendarDate(candidate) ? candidate : null;
  }

  return null;
}

/**
 * Parses flexible month inputs into YYYY-MM:
 * - YYYY-MM
 * - MM/YYYY (e.g. 12/2026 or 2/2026)
 * - "tháng này", "tháng trước"
 */
export function parseFlexibleMonth(raw: string, currentMonth: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (isValidMonth(trimmed)) {
    return trimmed;
  }

  const norm = normalizeAsciiLower(trimmed);
  if (norm === 'thang nay') return currentMonth;
  if (norm === 'thang truoc') {
    const year = Number(currentMonth.slice(0, 4));
    const month = Number(currentMonth.slice(5, 7));
    return month === 1
      ? `${year - 1}-12`
      : `${year}-${String(month - 1).padStart(2, '0')}`;
  }

  const my = trimmed.match(/^(\d{1,2})\/(\d{4})$/);
  if (my?.[1] && my[2]) {
    const candidate = `${my[2]}-${my[1].padStart(2, '0')}`;
    return isValidMonth(candidate) ? candidate : null;
  }

  return null;
}

/**
 * Formats an ISO date (YYYY-MM-DD) for Vietnamese Telegram display as DD/MM/YYYY.
 */
export function formatDisplayDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return isoDate;
  }
  return `${isoDate.slice(8, 10)}/${isoDate.slice(5, 7)}/${isoDate.slice(0, 4)}`;
}

/**
 * Formats an ISO month (YYYY-MM) for Vietnamese Telegram display as MM/YYYY.
 */
export function formatDisplayMonth(isoMonth: string): string {
  if (!/^\d{4}-\d{2}$/.test(isoMonth)) {
    return isoMonth;
  }
  return `${isoMonth.slice(5, 7)}/${isoMonth.slice(0, 4)}`;
}

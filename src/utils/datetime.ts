export const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';

export function nowIso(): string {
  return new Date().toISOString();
}

export function todayInTimezone(timeZone: string = DEFAULT_TIMEZONE, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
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

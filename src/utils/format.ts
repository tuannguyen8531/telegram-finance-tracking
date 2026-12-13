export const transactionTypes = { INCOME: 'Thu nhập', EXPENSE: 'Chi tiêu', TRANSFER: 'Chuyển ví' };

export function formatVnd(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const formatted = Math.abs(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${formatted} đ`;
}

/**
 * Parses common Vietnamese shorthand amounts into integer VND:
 * - "45k", "45K", "45 nghìn" -> 45000
 * - "1.5tr", "1,5tr", "1.5m", "1tr5" -> 1500000
 * - "50000", "50.000", "50,000", "-100k" -> integer VND
 */
export function parseVietnameseAmount(raw: string): number | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/^[(\["']+/, '')
    .replace(/[.,!?;:)\]"']+$/, '');
  if (!cleaned) return null;

  const sign = cleaned.startsWith('-') ? -1 : 1;
  const body = cleaned.replace(/^[+-]/, '').replace(/(vnd|đ|d)$/, '');

  const half = body.match(/^(\d+)(?:triệu|trieu|củ|cu)(?:rưỡi|ruoi)$/);
  if (half) {
    const value = Number(half[1]) * 1_000_000 + 500_000;
    return Number.isSafeInteger(value) ? sign * value : null;
  }

  // Pattern: 1tr5 or 2m5 -> 1_500_000 / 2_500_000
  const splitMillion = body.match(/^(\d+)(?:tr|triệu|trieu|m|củ|cu)(\d+)$/);
  if (splitMillion) {
    const whole = Number(splitMillion[1]);
    const fracDigits = splitMillion[2] ?? '0';
    const frac = Number(fracDigits) / Math.pow(10, fracDigits.length);
    const val = Math.round((whole + frac) * 1_000_000);
    return Number.isSafeInteger(val) ? sign * val : null;
  }

  // Pattern: 1.5tr, 1,5m, 2tr
  const million = body.match(/^(\d+(?:[.,]\d+)?)(?:tr|triệu|trieu|m|củ|cu)$/);
  if (million && million[1]) {
    const num = Number(million[1].replace(',', '.'));
    const val = Math.round(num * 1_000_000);
    return Number.isSafeInteger(val) ? sign * val : null;
  }

  // Pattern: 45k, 45.5k, 45nghìn
  const thousand = body.match(/^(\d+(?:[.,]\d+)?)(?:k|ng|nghìn|nghin|ngàn|ngan)$/);
  if (thousand && thousand[1]) {
    const num = Number(thousand[1].replace(',', '.'));
    const val = Math.round(num * 1_000);
    return Number.isSafeInteger(val) ? sign * val : null;
  }

  // Pattern: plain integer with optional thousand separators (50.000 or 50,000 or 50000)
  if (/^\d{1,3}([.,]\d{3})+$/.test(body)) {
    const val = Number(body.replace(/[.,]/g, ''));
    return Number.isSafeInteger(val) ? sign * val : null;
  }

  if (/^\d+$/.test(body)) {
    const val = Number(body);
    return Number.isSafeInteger(val) ? sign * val : null;
  }

  return null;
}

/**
 * Escapes a single CSV cell and guards against Spreadsheet Formula Injection
 * (cells starting with =, +, -, @, tab, or CR are prefixed with a single quote).
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Builds a UTF-8 BOM CSV string so Microsoft Excel on Windows displays
 * Vietnamese diacritics properly on double-click.
 */
export function buildCsv(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function normalizeVietnamese(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/**
 * Normalizes a category name per docs/plan.md §4.2:
 * NFC Unicode normalization, trimmed, collapsed internal whitespace, case-insensitive,
 * while preserving Vietnamese diacritics so distinct Vietnamese words remain distinct.
 */
export function normalizeCategoryNameKey(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function capitalizeFirst(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const [first, ...rest] = Array.from(trimmed);
  return first ? first.toLocaleUpperCase('vi-VN') + rest.join('') : '';
}

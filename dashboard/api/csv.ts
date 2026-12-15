import type { TransactionDetail, TransactionType } from '../../src/types';

const CSV_BOM = '\uFEFF';
const FORMULA_PREFIX_RE = /^[\s]*[=+\-@\t\r]/;

const TYPE_LABELS: Record<TransactionType, string> = {
  INCOME: 'Thu nhập',
  EXPENSE: 'Chi tiêu',
  TRANSFER: 'Chuyển ví',
};

/**
 * Neutralizes spreadsheet formula injection (Excel / Google Sheets / LibreOffice)
 * for text fields and escapes RFC 4180 CSV special characters.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }

  let text = String(value);
  if (FORMULA_PREFIX_RE.test(text)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildTransactionsCsv(items: TransactionDetail[]): string {
  const header = [
    'Ngày',
    'Loại',
    'Số tiền (VND)',
    'Danh mục',
    'Ví nguồn',
    'Ví đích',
    'Ghi chú',
    'Mã giao dịch',
  ]
    .map(sanitizeCsvCell)
    .join(',');

  const rows = items.map((tx) =>
    [
      tx.date,
      TYPE_LABELS[tx.type] ?? tx.type,
      tx.amount,
      tx.type === 'TRANSFER' ? '' : tx.categoryName,
      tx.walletName,
      tx.type === 'TRANSFER' ? tx.toWalletName : '',
      tx.note,
      tx.id,
    ]
      .map(sanitizeCsvCell)
      .join(','),
  );

  return `${CSV_BOM}${[header, ...rows].join('\r\n')}\r\n`;
}

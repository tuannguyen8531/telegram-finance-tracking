import type { Category, ParsedTransactionDraft, TransactionType, Wallet } from '../types';
import { newId } from './crypto';
import { isValidCalendarDate } from './datetime';
import { transactionTypes, normalizeVietnamese, parseVietnameseAmount } from './format';

export const MAX_CSV_IMPORT_ROWS = 100;

/**
 * RFC-4180 compliant CSV parser supporting UTF-8 BOM, quoted fields,
 * escaped quotes (""), and CRLF/LF line endings.
 */
export function parseCsvRows(input: string): string[][] {
  const text = input.startsWith('\uFEFF') ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function unguardCsvFormula(value: string): string {
  if (value.length >= 2 && value[0] === "'" && /^[=+\-@\t\r]/.test(value[1]!)) {
    return value.slice(1);
  }
  return value;
}

export interface CsvImportParseResult {
  drafts: Array<ParsedTransactionDraft & { requestId: string }>;
  errors: string[];
  totalRows: number;
}

/**
 * Parses an exported finance CSV into validated transaction drafts ready for batch import.
 * Expected columns (case-insensitive): date, type, amount, wallet, [toWallet], [category], [note], [id].
 */
export function parseTransactionsCsv(
  csvText: string,
  wallets: Wallet[],
  categories: Category[],
  today: string,
  maxRows = MAX_CSV_IMPORT_ROWS,
): CsvImportParseResult {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return {
      drafts: [],
      errors: ['Tệp CSV cần có dòng tiêu đề và ít nhất 1 dòng dữ liệu.'],
      totalRows: 0,
    };
  }

  const headers = rows[0]!.map((h) => h.trim().toLowerCase());
  const colIndex = (names: string[]): number =>
    headers.findIndex((h) => names.includes(h));

  const idxId = colIndex(['id']);
  const idxDate = colIndex(['date', 'ngay', 'ngày']);
  const idxType = colIndex(['type', 'loai', 'loại']);
  const idxAmount = colIndex(['amount', 'so_tien', 'số tiền']);
  const idxWallet = colIndex(['wallet', 'vi', 'ví']);
  const idxToWallet = colIndex(['towallet', 'to_wallet', 'vi_dich', 'ví đích']);
  const idxCategory = colIndex(['category', 'danh_muc', 'danh mục']);
  const idxNote = colIndex(['note', 'ghi_chu', 'ghi chú']);

  if (idxDate === -1 || idxType === -1 || idxAmount === -1 || idxWallet === -1) {
    return {
      drafts: [],
      errors: [
        'Thiếu cột bắt buộc. CSV cần có ít nhất các cột: date, type, amount, wallet (tùy chọn: toWallet, category, note, id).',
      ],
      totalRows: 0,
    };
  }

  const dataRows = rows.slice(1);
  if (dataRows.length > maxRows) {
    return {
      drafts: [],
      errors: [
        `Tệp CSV có ${dataRows.length} dòng, vượt quá giới hạn ${maxRows} dòng mỗi lần nhập. Vui lòng tách nhỏ tệp.`,
      ],
      totalRows: dataRows.length,
    };
  }

  const walletByNorm = new Map<string, Wallet>();
  for (const w of wallets) {
    walletByNorm.set(normalizeVietnamese(w.name), w);
  }

  const drafts: Array<ParsedTransactionDraft & { requestId: string }> = [];
  const errors: string[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const lineNo = i + 2;
    const cols = dataRows[i]!;
    const cell = (idx: number): string =>
      idx >= 0 ? unguardCsvFormula((cols[idx] ?? '').trim()) : '';

    const date = cell(idxDate);
    if (!isValidCalendarDate(date)) {
      errors.push(`Dòng ${lineNo}: ngày "${date}" không hợp lệ (cần YYYY-MM-DD).`);
      continue;
    }
    if (date > today) {
      errors.push(`Dòng ${lineNo}: ngày "${date}" nằm ở tương lai.`);
      continue;
    }

    const rawType = cell(idxType).toUpperCase();
    if (rawType !== 'INCOME' && rawType !== 'EXPENSE' && rawType !== 'TRANSFER') {
      errors.push(`Dòng ${lineNo}: loại "${rawType}" không hợp lệ (INCOME/EXPENSE/TRANSFER).`);
      continue;
    }
    const type = rawType as TransactionType;

    const rawAmount = cell(idxAmount);
    const amount = parseVietnameseAmount(rawAmount);
    if (amount === null || !Number.isSafeInteger(amount) || amount <= 0) {
      errors.push(`Dòng ${lineNo}: số tiền "${rawAmount}" không hợp lệ.`);
      continue;
    }

    const walletName = cell(idxWallet);
    const wallet = walletByNorm.get(normalizeVietnamese(walletName));
    if (!wallet) {
      errors.push(`Dòng ${lineNo}: không tìm thấy ví "${walletName}".`);
      continue;
    }

    let toWallet: Wallet | null = null;
    let category: Category | null = null;

    if (type === 'TRANSFER') {
      const toWalletName = cell(idxToWallet);
      toWallet = walletByNorm.get(normalizeVietnamese(toWalletName)) ?? null;
      if (!toWallet || toWallet.id === wallet.id) {
        errors.push(`Dòng ${lineNo}: ví đích "${toWalletName}" không hợp lệ hoặc trùng ví nguồn.`);
        continue;
      }
    } else {
      const catName = cell(idxCategory);
      const normCat = normalizeVietnamese(catName);
      category =
        categories.find(
          (c) => c.type === type && normalizeVietnamese(c.name) === normCat,
        ) ?? null;
      if (!category) {
        errors.push(`Dòng ${lineNo}: không tìm thấy danh mục ${transactionTypes[type]} "${catName}".`);
        continue;
      }
    }

    const rawId = cell(idxId);
    const requestId = rawId && rawId.length <= 64 ? rawId : newId();

    drafts.push({
      type,
      amount,
      date,
      walletId: wallet.id,
      walletName: wallet.name,
      toWalletId: toWallet?.id ?? '',
      toWalletName: toWallet?.name ?? '',
      categoryId: category?.id ?? '',
      categoryName: category?.name ?? '',
      note: cell(idxNote),
      source: 'fallback',
      requestId,
    });
  }

  return {
    drafts,
    errors,
    totalRows: dataRows.length,
  };
}

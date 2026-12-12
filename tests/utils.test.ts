import { describe, expect, it } from 'vitest';
import { timingSafeEqual } from '../src/utils/crypto';
import { parseCsvRows, parseTransactionsCsv } from '../src/utils/csv';
import {
  formatDisplayDate,
  formatDisplayMonth,
  isValidCalendarDate,
  isValidMonth,
  parseFlexibleDate,
  parseFlexibleMonth,
  shiftDays,
} from '../src/utils/datetime';
import {
  buildCsv,
  escapeCsvCell,
  formatVnd,
  normalizeCategoryNameKey,
  parseVietnameseAmount,
} from '../src/utils/format';

describe('parseVietnameseAmount', () => {
  it('parses common Vietnamese shorthands', () => {
    expect(parseVietnameseAmount('45k')).toBe(45_000);
    expect(parseVietnameseAmount('45.5k')).toBe(45_500);
    expect(parseVietnameseAmount('1.5tr')).toBe(1_500_000);
    expect(parseVietnameseAmount('1,5tr')).toBe(1_500_000);
    expect(parseVietnameseAmount('1tr5')).toBe(1_500_000);
    expect(parseVietnameseAmount('2m')).toBe(2_000_000);
    expect(parseVietnameseAmount('50.000')).toBe(50_000);
    expect(parseVietnameseAmount('50000đ')).toBe(50_000);
    expect(parseVietnameseAmount('-100k')).toBe(-100_000);
    expect(parseVietnameseAmount('60k.')).toBe(60_000);
    expect(parseVietnameseAmount('(45k)')).toBe(45_000);
    expect(parseVietnameseAmount('1.5tr,')).toBe(1_500_000);
    expect(parseVietnameseAmount('50.000!')).toBe(50_000);
    expect(parseVietnameseAmount('-100k.')).toBe(-100_000);
  });

  it('returns null for non-amounts', () => {
    expect(parseVietnameseAmount('')).toBeNull();
    expect(parseVietnameseAmount('abc')).toBeNull();
  });
});

describe('formatVnd', () => {
  it('formats positive and negative VND integers', () => {
    expect(formatVnd(45_000)).toBe('45.000 đ');
    expect(formatVnd(-1_250_000)).toBe('-1.250.000 đ');
    expect(formatVnd(0)).toBe('0 đ');
  });
});

describe('CSV export safety', () => {
  it('guards against formula injection and includes UTF-8 BOM', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+100')).toBe("'+100");
    expect(escapeCsvCell('Ăn, uống')).toBe('"Ăn, uống"');

    const csv = buildCsv(['note', 'amount'], [['=cmd', 45000]]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=cmd,45000");
  });
});

describe('datetime helpers', () => {
  it('validates real calendar dates including leap years', () => {
    expect(isValidCalendarDate('2024-02-29')).toBe(true);
    expect(isValidCalendarDate('2026-02-29')).toBe(false);
    expect(isValidCalendarDate('2026-13-01')).toBe(false);
    expect(isValidMonth('2026-12')).toBe(true);
    expect(isValidMonth('2026-00')).toBe(false);
    expect(shiftDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('parses flexible Vietnamese dates (DD/MM/YYYY, DD/MM, YYYY-MM-DD, relative) and months', () => {
    expect(parseFlexibleDate('10/12/2026', '2026-12-12')).toBe('2026-12-10');
    expect(parseFlexibleDate('5/2', '2026-12-12')).toBe('2026-02-05');
    expect(parseFlexibleDate('hôm qua', '2026-12-12')).toBe('2026-12-11');
    expect(parseFlexibleDate('2026-12-01', '2026-12-12')).toBe('2026-12-01');
    expect(parseFlexibleDate('31/02/2026', '2026-12-12')).toBeNull();

    expect(parseFlexibleMonth('11/2026', '2026-12')).toBe('2026-11');
    expect(parseFlexibleMonth('2/2026', '2026-12')).toBe('2026-02');
    expect(parseFlexibleMonth('tháng trước', '2026-01')).toBe('2025-12');
    expect(parseFlexibleMonth('2026-12', '2026-12')).toBe('2026-12');
    expect(parseFlexibleMonth('13/2026', '2026-12')).toBeNull();

    expect(formatDisplayDate('2026-12-05')).toBe('05/12/2026');
    expect(formatDisplayMonth('2026-12')).toBe('12/2026');
  });
});

describe('timingSafeEqual', () => {
  it('compares secrets accurately', async () => {
    expect(await timingSafeEqual('secret-abc', 'secret-abc')).toBe(true);
    expect(await timingSafeEqual('secret-abc', 'secret-abd')).toBe(false);
    expect(await timingSafeEqual('short', 'longer-string')).toBe(false);
  });
});

describe('normalizeCategoryNameKey', () => {
  it('normalizes NFC, collapses whitespace, ignores case, and keeps Vietnamese diacritics', () => {
    expect(normalizeCategoryNameKey('  Ăn   Uống ')).toBe('ăn uống');
    expect(normalizeCategoryNameKey('an uong')).not.toBe(normalizeCategoryNameKey('ăn uống'));
  });
});

describe('CSV parsing and import', () => {
  it('parses UTF-8 BOM, quoted fields, and escaped quotes', () => {
    const raw = '\uFEFFdate,type,amount,note\r\n2026-12-10,EXPENSE,45000,"Ăn phở, ""đặc biệt"""\r\n';
    const rows = parseCsvRows(raw);
    expect(rows).toHaveLength(2);
    expect(rows[1]?.[3]).toBe('Ăn phở, "đặc biệt"');
  });

  it('validates exported CSV rows and reports invalid rows cleanly', () => {
    const wallets = [
      {
        id: 'w1',
        name: 'VCB',
        type: 'BANK' as const,
        openingBalance: 1_000_000,
        openedOn: '2026-01-01',
        isArchived: false,
        createdAt: '',
        updatedAt: '',
      },
    ];
    const categories = [
      {
        id: 'c1',
        name: 'Ăn uống',
        type: 'EXPENSE' as const,
        icon: '',
        color: '',
        sortOrder: 1,
        isArchived: false,
        createdAt: '',
        updatedAt: '',
      },
    ];

    const csv = [
      '\uFEFFid,date,type,amount,wallet,toWallet,category,note',
      'tx-100,2026-12-10,EXPENSE,45000,VCB,,Ăn uống,\'=Phở sáng',
      ',2027-01-01,EXPENSE,50000,VCB,,Ăn uống,Future date',
      ',2026-12-10,EXPENSE,50000,UnknownWallet,,Ăn uống,Bad wallet',
    ].join('\n');

    const result = parseTransactionsCsv(csv, wallets, categories, '2026-12-11');
    expect(result.totalRows).toBe(3);
    expect(result.drafts).toHaveLength(1);
    expect(result.drafts[0]).toMatchObject({
      requestId: 'tx-100',
      date: '2026-12-10',
      amount: 45_000,
      walletId: 'w1',
      categoryId: 'c1',
      note: '=Phở sáng',
    });
    expect(result.errors).toHaveLength(2);
  });
});

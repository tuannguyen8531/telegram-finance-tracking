import { describe, expect, it } from 'vitest';
import { timingSafeEqual } from '../src/utils/crypto';
import { isValidCalendarDate, isValidMonth, shiftDays } from '../src/utils/datetime';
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

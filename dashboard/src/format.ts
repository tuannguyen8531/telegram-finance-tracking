import { DEFAULT_TIMEZONE } from '../../src/config';
import type { BudgetItem, PreviousMonthComparison, TransactionType, WalletType } from './types';

const MASKED_VND = '•••••• đ';

export function formatVnd(amount: number, hideAmounts = false): string {
  if (hideAmounts) return MASKED_VND;
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${rounded < 0 ? '−' : ''}${abs} đ`;
}

export function formatSignedAmount(
  type: TransactionType,
  amount: number,
  hideAmounts = false,
): string {
  if (hideAmounts) return MASKED_VND;
  const formatted = formatVnd(Math.abs(amount), false);
  if (type === 'INCOME') return `+${formatted}`;
  if (type === 'EXPENSE') return `−${formatted}`;
  return formatted;
}

export function formatMonthLabel(yyyyMm: string): string {
  const [year, month] = yyyyMm.split('-');
  if (!year || !month) return yyyyMm;
  return `${month}/${year}`;
}

export function formatShortMonth(yyyyMm: string): string {
  const [, month] = yyyyMm.split('-');
  return month ? `T${Number(month)}` : yyyyMm;
}

export function formatDateVi(yyyyMmDd: string): string {
  const [year, month, day] = yyyyMmDd.split('-');
  if (!year || !month || !day) return yyyyMmDd;
  return `${day}/${month}/${year}`;
}

export function formatIsoDateVi(
  iso: string,
  timeZone: string = DEFAULT_TIMEZONE,
): string {
  if (!iso) return '';
  try {
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return formatDateVi(iso.slice(0, 10));
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(parsed);
  } catch {
    return formatDateVi(iso.slice(0, 10));
  }
}

const LUNAR_CAN = ['Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ', 'Canh', 'Tân', 'Nhâm', 'Quý'] as const;
const LUNAR_CHI = ['Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi', 'Thân', 'Dậu', 'Tuất', 'Hợi'] as const;

export function formatLunarDateVi(
  yyyyMmDd: string,
  timeZone: string = DEFAULT_TIMEZONE,
): string {
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-chinese', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(new Date(`${yyyyMmDd}T12:00:00+07:00`));
    const rawDay = parts.find((p) => p.type === 'day')?.value ?? '';
    const rawMonth = parts.find((p) => p.type === 'month')?.value ?? '';
    const rawYear =
      parts.find((p) => (p.type as string) === 'relatedYear' || p.type === 'year')?.value ?? '';
    if (!rawDay || !rawMonth) return '';
    const isLeap = rawMonth.endsWith('bis');
    const monthNum = rawMonth.replace(/bis$/, '').padStart(2, '0');
    const dayNum = rawDay.padStart(2, '0');
    const yearNum = Number(rawYear);
    const canChi =
      Number.isInteger(yearNum) && yearNum > 0
        ? ` ${LUNAR_CAN[(yearNum + 6) % 10]} ${LUNAR_CHI[(yearNum + 8) % 12]}`
        : '';
    return `${dayNum}/${monthNum}${isLeap ? ' nhuận' : ''}${canChi}`;
  } catch {
    return '';
  }
}

export function openNativePicker(input: { showPicker?: () => void }): void {
  try {
    input.showPicker?.();
  } catch {
    // Ignore when browser blocks programmatic showPicker
  }
}

export function formatShortDayVi(yyyyMmDd: string): string {
  const [, month, day] = yyyyMmDd.split('-');
  if (!month || !day) return yyyyMmDd;
  return `${day}/${month}`;
}

const WEEKDAYS_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;
const WEEKDAYS_LONG = [
  'Chủ Nhật',
  'Thứ Hai',
  'Thứ Ba',
  'Thứ Tư',
  'Thứ Năm',
  'Thứ Sáu',
  'Thứ Bảy',
] as const;

export function formatWeekdayShortVi(yyyyMmDd: string): string {
  const day = new Date(`${yyyyMmDd}T00:00:00Z`).getUTCDay();
  return WEEKDAYS_SHORT[day] ?? '';
}

export function formatDayHeadingVi(yyyyMmDd: string, today?: string): string {
  const dateText = formatDateVi(yyyyMmDd);
  if (today && yyyyMmDd === today) {
    return `Hôm nay · ${dateText}`;
  }
  if (today && yyyyMmDd === shiftDateIso(today, -1)) {
    return `Hôm qua · ${dateText}`;
  }
  const day = new Date(`${yyyyMmDd}T00:00:00Z`).getUTCDay();
  const weekday = WEEKDAYS_LONG[day] ?? '';
  return weekday ? `${weekday}, ${dateText}` : dateText;
}

export function shiftDateIso(yyyyMmDd: string, deltaDays: number): string {
  const d = new Date(`${yyyyMmDd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function monthDateBounds(yyyyMm: string): { fromDate: string; toDate: string } {
  const year = Number(yyyyMm.slice(0, 4));
  const month = Number(yyyyMm.slice(5, 7));
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    fromDate: `${yyyyMm}-01`,
    toDate: `${yyyyMm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function defaultTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatTimestampVi(iso: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function shiftMonth(yyyyMm: string, delta: number): string {
  const year = Number(yyyyMm.slice(0, 4));
  const monthIdx = Number(yyyyMm.slice(5, 7)) - 1 + delta;
  const nextYear = year + Math.floor(monthIdx / 12);
  const nextMonth = ((monthIdx % 12) + 12) % 12 + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

export function defaultCurrentMonth(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export const WALLET_TYPE_LABELS: Record<WalletType, string> = {
  CASH: 'Tiền mặt',
  BANK: 'Ngân hàng',
  EWALLET: 'Ví điện tử',
  OTHER: 'Khác',
};

export const TX_TYPE_LABELS: Record<TransactionType, string> = {
  INCOME: 'Thu nhập',
  EXPENSE: 'Chi tiêu',
  TRANSFER: 'Chuyển ví',
};

export function formatComparison(
  cmp: PreviousMonthComparison,
  hideAmounts: boolean,
): string {
  if (cmp.kind === 'no_data') {
    return 'Chưa có dữ liệu so sánh';
  }
  if (hideAmounts) {
    return 'So với tháng trước: •••';
  }
  if (cmp.kind === 'percent') {
    if (cmp.deltaVnd === 0) return 'Không đổi so với tháng trước';
    const sign = cmp.deltaPercent > 0 ? '+' : '−';
    return `${sign}${Math.abs(cmp.deltaPercent)}% so với tháng trước`;
  }
  if (cmp.deltaVnd === 0) return 'Không đổi so với tháng trước';
  return `${cmp.deltaVnd > 0 ? 'Tăng' : 'Giảm'} ${formatVnd(Math.abs(cmp.deltaVnd))} so với tháng trước`;
}

export function budgetMeta(budget: BudgetItem, hideAmounts: boolean): {
  label: string;
  detail: string;
  colorVar: string;
  barWidth: number;
  percentText: string;
} {
  const exactPercent = budget.amount > 0 ? (budget.spent / budget.amount) * 100 : 0;
  const roundedPercent = Math.round(exactPercent * 10) / 10;
  const percentText = hideAmounts ? '••%' : `${roundedPercent}%`;
  const barWidth = Math.min(100, Math.max(0, exactPercent));

  if (budget.uiStatus === 'exceeded') {
    return {
      label: 'Vượt hạn mức',
      detail: `Vượt ${formatVnd(Math.abs(budget.remaining), hideAmounts)}`,
      colorVar: 'var(--expense)',
      barWidth: 100,
      percentText,
    };
  }
  if (budget.uiStatus === 'reached') {
    return {
      label: 'Đã đạt hạn mức',
      detail: `Còn ${formatVnd(0, hideAmounts)}`,
      colorVar: 'var(--warning)',
      barWidth: 100,
      percentText,
    };
  }
  if (budget.uiStatus === 'warning') {
    return {
      label: 'Sắp đạt hạn mức',
      detail: `Còn ${formatVnd(budget.remaining, hideAmounts)}`,
      colorVar: 'var(--warning)',
      barWidth,
      percentText,
    };
  }
  return {
    label: 'Trong hạn mức',
    detail: `Còn ${formatVnd(budget.remaining, hideAmounts)}`,
    colorVar: 'var(--income)',
    barWidth,
    percentText,
  };
}
